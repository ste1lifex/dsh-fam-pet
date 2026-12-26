//! Opt-in login startup for the current Windows user. Never take a path from JS.
use std::ptr::null_mut;
use windows_sys::Win32::{
    Foundation::{ERROR_ACCESS_DENIED, ERROR_FILE_NOT_FOUND, ERROR_SUCCESS},
    System::Registry::{
        RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ,
    },
};

const RUN: *const u16 = windows_sys::w!(r"Software\Microsoft\Windows\CurrentVersion\Run");
const NAME: &str = "FemmeSoule.DSH";
const SUFFIX: &str = "\" --fam-login";

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

fn error(code: u32) -> String {
    if code == ERROR_ACCESS_DENIED {
        return "Windows 拒绝访问启动项，请检查系统权限".into();
    }
    format!("无法访问启动项（错误 {code}）")
}

fn read(name: &[u16]) -> Result<Option<String>, String> {
    let mut buf = [0u16; 261];
    let mut bytes = std::mem::size_of_val(&buf) as u32;
    // RegGetValueW includes a terminating NUL for REG_SZ.
    let code = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            RUN,
            name.as_ptr(),
            RRF_RT_REG_SZ,
            null_mut(),
            buf.as_mut_ptr().cast(),
            &mut bytes,
        )
    };
    match code {
        ERROR_FILE_NOT_FOUND => Ok(None),
        ERROR_SUCCESS if bytes >= 2 && bytes % 2 == 0 => {
            String::from_utf16(&buf[..bytes as usize / 2 - 1])
                .map(Some)
                .map_err(|_| "无法识别启动项".into())
        }
        _ => Err(error(code)),
    }
}

fn status(value: Option<&str>, command: &str) -> Result<&'static str, String> {
    match value {
        None => Ok("off"),
        Some(s) if s == command => Ok("on"),
        Some(s)
            if s.starts_with('"')
                && s.ends_with(SUFFIX)
                && s.matches('"').count() == 2
                && !s.contains('\0') =>
        {
            Ok("other")
        }
        _ => Err("同名启动项已被占用，未修改".into()),
    }
}

fn configure(name: &str, path: &str, enabled: Option<bool>) -> Result<&'static str, String> {
    let name = wide(name);
    let command = format!("\"{path}{SUFFIX}");
    let current = status(read(&name)?.as_deref(), &command)?;
    let Some(enable) = enabled else {
        return Ok(current);
    };
    if enable && current == "other" {
        return Err("请先关闭旧位置的启动项".into());
    }
    let expected = if enable { "on" } else { "off" };
    if current == expected {
        return Ok(current);
    }
    let code = if enable {
        let data = wide(&command);
        if data.len() > 261 {
            return Err("路径过长，请移到较短的目录后重试".into());
        }
        unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                RUN,
                name.as_ptr(),
                REG_SZ,
                data.as_ptr().cast(),
                (data.len() * 2) as u32,
            )
        }
    } else {
        unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, name.as_ptr()) }
    };
    if code != ERROR_SUCCESS {
        return Err(error(code));
    }
    if status(read(&name)?.as_deref(), &command)? != expected {
        return Err("系统未保留更改，请检查启动应用设置".into());
    }
    Ok(expected)
}

#[tauri::command]
pub fn login_startup(enabled: Option<bool>) -> Result<&'static str, String> {
    if crate::verifying() && enabled.is_some() {
        return Err("自检不会修改启动项".into());
    }
    let exe = std::env::current_exe().map_err(|_| "无法获取程序位置")?;
    configure(NAME, exe.to_str().ok_or("无法识别程序路径")?, enabled)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_only_our_commands() {
        let cmd = r#""C:\My Apps\醺儿.exe" --fam-login"#;
        assert_eq!(status(None, cmd).unwrap(), "off");
        assert_eq!(status(Some(cmd), cmd).unwrap(), "on");
        assert_eq!(status(Some(cmd), "new").unwrap(), "other");
        assert!(status(Some("another.exe"), cmd).is_err());
        assert!(error(ERROR_ACCESS_DENIED).contains("拒绝"));
    }

    // Explicit local smoke test only. Never touch the user's real value.
    #[test]
    #[ignore = "temporarily registers and removes a separate HKCU Run entry"]
    fn login_round_trip() {
        let name = format!("FemmeSoule.Test.{}", std::process::id());
        let exe = std::env::current_exe().unwrap();
        let path = exe.to_str().unwrap();
        assert_eq!(read(&wide(&name)).unwrap(), None);
        struct Cleanup(String);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                unsafe {
                    RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, wide(&self.0).as_ptr());
                }
            }
        }
        let _cleanup = Cleanup(name.clone());
        assert_eq!(configure(&name, path, Some(true)).unwrap(), "on");
        assert_eq!(
            read(&wide(&name)).unwrap().unwrap(),
            format!("\"{path}\" --fam-login")
        );
        assert_eq!(configure(&name, path, None).unwrap(), "on");
        assert_eq!(configure(&name, "moved", None).unwrap(), "other");
        assert_eq!(configure(&name, path, Some(false)).unwrap(), "off");
        assert!(read(&wide(&name)).unwrap().is_none());
    }
}
