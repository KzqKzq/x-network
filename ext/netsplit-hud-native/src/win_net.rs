use crate::model::AdapterInfo;
use std::collections::HashMap;
use std::net::Ipv4Addr;

#[derive(Debug, Clone)]
pub struct TcpConn {
    pub local_ip: Ipv4Addr,
    pub local_port: u16,
    pub remote_ip: Ipv4Addr,
    pub remote_port: u16,
    pub pid: u32,
}

#[derive(Debug, Clone)]
pub struct SystemProxyInfo {
    pub enabled: bool,
    pub server: String,
}

#[cfg(not(windows))]
pub fn list_adapters() -> Vec<AdapterInfo> {
    Vec::new()
}

#[cfg(not(windows))]
pub fn list_active_tcp_connections() -> Vec<TcpConn> {
    Vec::new()
}

#[cfg(not(windows))]
pub fn read_system_proxy() -> SystemProxyInfo {
    SystemProxyInfo {
        enabled: false,
        server: String::new(),
    }
}

#[cfg(not(windows))]
pub fn get_process_path(_pid: u32) -> Option<String> {
    None
}

#[cfg(not(windows))]
pub fn extract_icon_data_uri(_exe_path: &str) -> Option<String> {
    None
}

#[cfg(windows)]
mod imp {
    use super::*;
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::Foundation::{CloseHandle, ERROR_BUFFER_OVERFLOW, NO_ERROR};
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, DIB_RGB_COLORS,
        DeleteDC, DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC,
    };
    use windows::Win32::NetworkManagement::IpHelper::{
        GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST,
        GetAdaptersAddresses, GetExtendedTcpTable, GetIfEntry2, IP_ADAPTER_ADDRESSES_LH,
        MIB_IF_ROW2, MIB_TCP_STATE_CLOSE_WAIT, MIB_TCP_STATE_ESTAB, MIB_TCP_STATE_SYN_RCVD,
        MIB_TCP_STATE_SYN_SENT, MIB_TCPROW_OWNER_PID, MIB_TCPTABLE_OWNER_PID,
        TCP_TABLE_OWNER_PID_ALL,
    };
    use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;
    use windows::Win32::Networking::WinSock::{AF_INET, SOCKADDR_IN};
    use windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES;
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, REG_DWORD, REG_SZ, RegCloseKey, RegOpenKeyExW,
        RegQueryValueExW,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        QueryFullProcessImageNameW,
    };
    use windows::Win32::UI::Shell::{
        ExtractIconExW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON, SHGetFileInfoW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, ICONINFO};
    use windows::core::{PCWSTR, PWSTR};

    unsafe fn pwstr_to_string(ptr: PWSTR) -> String {
        if ptr.is_null() {
            return String::new();
        }
        unsafe { ptr.to_string().unwrap_or_default() }
    }

    pub fn list_adapters() -> Vec<AdapterInfo> {
        let mut out = Vec::new();
        let flags = GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
        let mut buf_len: u32 = 32 * 1024;

        for _ in 0..3 {
            let mut buf: Vec<u64> = vec![0u64; (buf_len as usize).div_ceil(8)];
            let ptr = buf.as_mut_ptr() as *mut IP_ADAPTER_ADDRESSES_LH;
            let ret = unsafe { GetAdaptersAddresses(AF_INET.0 as u32, flags, None, Some(ptr), &mut buf_len) };
            if ret == ERROR_BUFFER_OVERFLOW.0 {
                continue;
            }
            if ret != NO_ERROR.0 {
                return out;
            }

            let mut cur = ptr as *const IP_ADAPTER_ADDRESSES_LH;
            while !cur.is_null() {
                let adapter = unsafe { &*cur };
                // Skip loopback (IfType 24) and pure software tunnel (131) unless it has a real IP
                let if_type_num = adapter.IfType;
                if if_type_num != 24 {
                    let name = unsafe { pwstr_to_string(adapter.FriendlyName) };
                    let description = unsafe { pwstr_to_string(adapter.Description) };
                    let up = adapter.OperStatus == IfOperStatusUp;
                    let if_index = unsafe { adapter.Anonymous1.Anonymous.IfIndex };

                    let mut all_ipv4 = Vec::new();
                    let mut u = adapter.FirstUnicastAddress;
                    while !u.is_null() {
                        let ua = unsafe { &*u };
                        let sa = ua.Address.lpSockaddr;
                        if !sa.is_null() && unsafe { (*sa).sa_family } == AF_INET {
                            let sin = unsafe { &*(sa as *const SOCKADDR_IN) };
                            let octets = unsafe { sin.sin_addr.S_un.S_un_b };
                            let ip = Ipv4Addr::new(octets.s_b1, octets.s_b2, octets.s_b3, octets.s_b4);
                            if !ip.is_loopback() && !ip.is_unspecified() {
                                all_ipv4.push(ip.to_string());
                            }
                        }
                        u = ua.Next;
                    }

                    let if_type = match if_type_num {
                        71 => "wifi",
                        6 => "ethernet",
                        _ => "other",
                    }
                    .to_string();

                    let (in_octets, out_octets) = {
                        let mut row = MIB_IF_ROW2 {
                            InterfaceLuid: adapter.Luid,
                            InterfaceIndex: if_index,
                            ..Default::default()
                        };
                        if unsafe { GetIfEntry2(&mut row) }.is_ok() {
                            (row.InOctets, row.OutOctets)
                        } else {
                            (0, 0)
                        }
                    };

                    // Filter out virtual/disconnected noise that has no IP and isn't Ethernet/WiFi
                    let keep = up || !all_ipv4.is_empty() || if_type == "wifi" || if_type == "ethernet";
                    let lower_desc = description.to_ascii_lowercase();
                    let is_noise = lower_desc.contains("microsoft wi-fi direct")
                        || lower_desc.contains("teredo")
                        || lower_desc.contains("6to4")
                        || lower_desc.contains("isatap")
                        || lower_desc.contains("wan miniport")
                        || lower_desc.contains("kernel debug");

                    if keep && !is_noise && !name.is_empty() {
                        let ipv4 = all_ipv4.first().cloned().unwrap_or_default();
                        out.push(AdapterInfo {
                            name,
                            description,
                            ipv4,
                            all_ipv4,
                            up,
                            if_type,
                            if_index,
                            in_octets,
                            out_octets,
                        });
                    }
                }
                cur = adapter.Next;
            }
            break;
        }
        out
    }

    pub fn list_active_tcp_connections() -> Vec<TcpConn> {
        let mut out = Vec::new();
        let mut size: u32 = 0;
        let _ = unsafe {
            GetExtendedTcpTable(None, &mut size, false, AF_INET.0 as u32, TCP_TABLE_OWNER_PID_ALL, 0)
        };
        if size == 0 {
            return out;
        }
        // Add headroom in case connections grew between calls
        size += 8192;
        let mut buf: Vec<u8> = vec![0u8; size as usize];
        let ret = unsafe {
            GetExtendedTcpTable(
                Some(buf.as_mut_ptr() as *mut _),
                &mut size,
                false,
                AF_INET.0 as u32,
                TCP_TABLE_OWNER_PID_ALL,
                0,
            )
        };
        if ret != NO_ERROR.0 {
            return out;
        }

        let table = unsafe { &*(buf.as_ptr() as *const MIB_TCPTABLE_OWNER_PID) };
        let count = table.dwNumEntries as usize;
        let rows_ptr = &table.table[0] as *const MIB_TCPROW_OWNER_PID;
        let max_rows = (buf.len().saturating_sub(4)) / std::mem::size_of::<MIB_TCPROW_OWNER_PID>();
        let safe_count = count.min(max_rows);

        for i in 0..safe_count {
            let row = unsafe { &*rows_ptr.add(i) };
            let state = row.dwState as i32;
            let active = state == MIB_TCP_STATE_ESTAB.0
                || state == MIB_TCP_STATE_SYN_SENT.0
                || state == MIB_TCP_STATE_SYN_RCVD.0
                || state == MIB_TCP_STATE_CLOSE_WAIT.0;
            if !active {
                continue;
            }
            let local_ip = Ipv4Addr::from(u32::from_be(row.dwLocalAddr));
            let remote_ip = Ipv4Addr::from(u32::from_be(row.dwRemoteAddr));
            let local_port = u16::from_be((row.dwLocalPort & 0xFFFF) as u16);
            let remote_port = u16::from_be((row.dwRemotePort & 0xFFFF) as u16);

            if remote_ip.is_unspecified() {
                continue;
            }

            out.push(TcpConn {
                local_ip,
                local_port,
                remote_ip,
                remote_port,
                pid: row.dwOwningPid,
            });
        }
        out
    }

    pub fn read_system_proxy() -> SystemProxyInfo {
        let subkey: Vec<u16> = OsString::from(
            "Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings",
        )
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

        let mut hkey = HKEY::default();
        if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(subkey.as_ptr()), 0, KEY_READ, &mut hkey) }.is_err() {
            return SystemProxyInfo {
                enabled: false,
                server: String::new(),
            };
        }

        let mut enabled = false;
        let mut server = String::new();

        // ProxyEnable (DWORD)
        let val_enable: Vec<u16> = OsString::from("ProxyEnable")
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let mut dtype = REG_DWORD;
        let mut dword_val: u32 = 0;
        let mut data_len: u32 = 4;
        if unsafe {
            RegQueryValueExW(
                hkey,
                PCWSTR(val_enable.as_ptr()),
                None,
                Some(&mut dtype),
                Some(&mut dword_val as *mut u32 as *mut u8),
                Some(&mut data_len),
            )
        }
        .is_ok()
        {
            enabled = dword_val != 0;
        }

        // ProxyServer (REG_SZ)
        let val_server: Vec<u16> = OsString::from("ProxyServer")
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let mut stype = REG_SZ;
        let mut slen: u32 = 0;
        if unsafe {
            RegQueryValueExW(
                hkey,
                PCWSTR(val_server.as_ptr()),
                None,
                Some(&mut stype),
                None,
                Some(&mut slen),
            )
        }
        .is_ok()
            && slen > 0
            && slen < 4096
        {
            let mut sbuf: Vec<u16> = vec![0u16; (slen as usize).div_ceil(2)];
            if unsafe {
                RegQueryValueExW(
                    hkey,
                    PCWSTR(val_server.as_ptr()),
                    None,
                    Some(&mut stype),
                    Some(sbuf.as_mut_ptr() as *mut u8),
                    Some(&mut slen),
                )
            }
            .is_ok()
            {
                let nul_pos = sbuf.iter().position(|&c| c == 0).unwrap_or(sbuf.len());
                server = String::from_utf16_lossy(&sbuf[..nul_pos]);
            }
        }

        let _ = unsafe { RegCloseKey(hkey) };
        SystemProxyInfo { enabled, server }
    }

    pub fn get_process_path(pid: u32) -> Option<String> {
        if pid == 0 || pid == 4 {
            return None;
        }
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
        let mut buf: Vec<u16> = vec![0u16; 1024];
        let mut len: u32 = buf.len() as u32;
        let ok = unsafe {
            QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len)
        };
        let _ = unsafe { CloseHandle(handle) };
        if ok.is_ok() && len > 0 {
            Some(String::from_utf16_lossy(&buf[..len as usize]))
        } else {
            None
        }
    }

    fn has_embedded_icon(path: &str) -> bool {
        let wide: Vec<u16> = OsString::from(path)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let count = unsafe { ExtractIconExW(PCWSTR(wide.as_ptr()), -1, None, None, 0) };
        count > 0 && count != u32::MAX
    }

    fn resolve_icon_exe(exe_path: &str) -> Option<String> {
        if has_embedded_icon(exe_path) {
            return Some(exe_path.to_string());
        }
        // Helper/CLI exe (e.g. language_server.exe, verge-mihomo.exe, WXWorkWeb.exe) has no icon:
        // search same directory and up to 3 parent directories for the parent GUI executable.
        let mut dir = std::path::Path::new(exe_path).parent();
        for _ in 0..4 {
            let Some(d) = dir else { break };
            if let Ok(entries) = std::fs::read_dir(d) {
                let mut candidates: Vec<String> = Vec::new();
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("exe")).unwrap_or(false) {
                        let fname = p.file_name().and_then(|n| n.to_str()).unwrap_or("").to_ascii_lowercase();
                        if fname.contains("unins") || fname.contains("elevate") || fname.contains("crash") || fname.contains("setup") {
                            continue;
                        }
                        if let Some(s) = p.to_str() {
                            candidates.push(s.to_string());
                        }
                    }
                }
                // Prefer exe matching parent folder name (e.g. Antigravity\Antigravity.exe)
                let dir_name = d.file_name().and_then(|n| n.to_str()).unwrap_or("").to_ascii_lowercase();
                candidates.sort_by_key(|c| {
                    let stem = std::path::Path::new(c)
                        .file_stem()
                        .and_then(|n| n.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    if !dir_name.is_empty() && (stem == dir_name || dir_name.contains(&stem)) {
                        0
                    } else {
                        1
                    }
                });
                for c in candidates {
                    if has_embedded_icon(&c) {
                        return Some(c);
                    }
                }
            }
            dir = d.parent();
        }
        None
    }

    pub fn extract_icon_data_uri(exe_path: &str) -> Option<String> {
        if exe_path.is_empty() {
            return None;
        }
        let target_exe = resolve_icon_exe(exe_path)?;
        let wide: Vec<u16> = OsString::from(&target_exe)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();

        let mut shfi = SHFILEINFOW::default();
        let res = unsafe {
            SHGetFileInfoW(
                PCWSTR(wide.as_ptr()),
                FILE_FLAGS_AND_ATTRIBUTES(0),
                Some(&mut shfi),
                std::mem::size_of::<SHFILEINFOW>() as u32,
                SHGFI_ICON | SHGFI_LARGEICON,
            )
        };
        if res == 0 || shfi.hIcon.is_invalid() {
            return None;
        }

        let hicon = shfi.hIcon;
        let mut icon_info = ICONINFO::default();
        let got_info = unsafe { GetIconInfo(hicon, &mut icon_info) }.is_ok();
        if !got_info {
            let _ = unsafe { DestroyIcon(hicon) };
            return None;
        }

        let mut png_uri = None;
        if !icon_info.hbmColor.is_invalid() {
            let mut bmp = BITMAP::default();
            let got_bmp = unsafe {
                GetObjectW(
                    icon_info.hbmColor,
                    std::mem::size_of::<BITMAP>() as i32,
                    Some(&mut bmp as *mut BITMAP as *mut _),
                )
            };
            if got_bmp > 0 && bmp.bmWidth > 0 && bmp.bmHeight > 0 && bmp.bmWidth <= 128 && bmp.bmHeight <= 128 {
                let width = bmp.bmWidth as u32;
                let height = bmp.bmHeight as u32;
                let screen_dc = unsafe { GetDC(None) };
                let mem_dc = unsafe { CreateCompatibleDC(screen_dc) };

                let mut bmi = BITMAPINFO {
                    bmiHeader: BITMAPINFOHEADER {
                        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                        biWidth: width as i32,
                        biHeight: -(height as i32), // top-down
                        biPlanes: 1,
                        biBitCount: 32,
                        biCompression: BI_RGB.0,
                        ..Default::default()
                    },
                    ..Default::default()
                };

                let mut pixels: Vec<u8> = vec![0u8; (width * height * 4) as usize];
                let lines = unsafe {
                    GetDIBits(
                        mem_dc,
                        icon_info.hbmColor,
                        0,
                        height,
                        Some(pixels.as_mut_ptr() as *mut _),
                        &mut bmi,
                        DIB_RGB_COLORS,
                    )
                };

                let _ = unsafe { DeleteDC(mem_dc) };
                let _ = unsafe { ReleaseDC(None, screen_dc) };

                if lines > 0 {
                    // Convert BGRA -> RGBA and fix icons whose alpha channel is all zero
                    let mut has_alpha = false;
                    for chunk in pixels.chunks_exact_mut(4) {
                        chunk.swap(0, 2);
                        if chunk[3] != 0 {
                            has_alpha = true;
                        }
                    }
                    if !has_alpha {
                        for chunk in pixels.chunks_exact_mut(4) {
                            if chunk[0] != 0 || chunk[1] != 0 || chunk[2] != 0 {
                                chunk[3] = 255;
                            }
                        }
                    }

                    let mut png_bytes = Vec::new();
                    let encoded_ok = {
                        let mut encoder = png::Encoder::new(&mut png_bytes, width, height);
                        encoder.set_color(png::ColorType::Rgba);
                        encoder.set_depth(png::BitDepth::Eight);
                        encoder
                            .write_header()
                            .and_then(|mut writer| writer.write_image_data(&pixels))
                            .is_ok()
                    };
                    if encoded_ok {
                        png_uri = Some(format!(
                            "data:image/png;base64,{}",
                            STANDARD.encode(&png_bytes)
                        ));
                    }
                }
            }
        }

        if !icon_info.hbmColor.is_invalid() {
            let _ = unsafe { DeleteObject(icon_info.hbmColor) };
        }
        if !icon_info.hbmMask.is_invalid() {
            let _ = unsafe { DeleteObject(icon_info.hbmMask) };
        }
        let _ = unsafe { DestroyIcon(hicon) };
        png_uri
    }
}

#[cfg(windows)]
pub use imp::{
    extract_icon_data_uri, get_process_path, list_active_tcp_connections, list_adapters,
    read_system_proxy,
};

/// Helper to cache PID -> (exe_name, full_path) within a single poll tick.
pub fn resolve_pid_cached(
    pid: u32,
    cache: &mut HashMap<u32, (String, String)>,
) -> Option<(String, String)> {
    if let Some(v) = cache.get(&pid) {
        return Some(v.clone());
    }
    let path = get_process_path(pid)?;
    let name = std::path::Path::new(&path)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let entry = (name, path);
    cache.insert(pid, entry.clone());
    Some(entry)
}
