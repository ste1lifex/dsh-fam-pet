use tauri::WebviewWindow;
use windows_sys::Win32::{
    Foundation::RECT,
    UI::WindowsAndMessaging::{
        GetClassNameW, GetDesktopWindow, GetForegroundWindow, GetShellWindow, GetWindowLongW,
        GetWindowRect, IsIconic, IsWindowVisible, IsZoomed, GWL_STYLE, WS_CAPTION,
    },
};

pub fn suspend(window: &WebviewWindow, suspend: bool) -> tauri::Result<()> {
    if suspend {
        window.eval("window.dispatchEvent(new Event('fam-pause'))")?;
        window.hide()
    } else {
        window.show()?;
        window.eval("window.dispatchEvent(new Event('fam-resume'))")
    }
}

fn covers_screen(r: RECT, screen: RECT, maximized_with_frame: bool) -> bool {
    !maximized_with_frame
        && r.left <= screen.left + 1
        && r.top <= screen.top + 1
        && r.right >= screen.right - 1
        && r.bottom >= screen.bottom - 1
}

pub fn covered(window: &WebviewWindow) -> tauri::Result<bool> {
    let Some(monitor) = window.current_monitor()? else {
        return Ok(false);
    };
    let origin = monitor.position();
    let size = monitor.size();
    let screen = RECT {
        left: origin.x,
        top: origin.y,
        right: origin.x + size.width as i32,
        bottom: origin.y + size.height as i32,
    };
    let own = window.hwnd()?.0;
    // SAFETY: query only the foreground HWND, with stack-owned output buffers.
    unsafe {
        let fg = GetForegroundWindow();
        if fg.is_null()
            || fg == own
            || fg == GetDesktopWindow()
            || fg == GetShellWindow()
            || IsIconic(fg) != 0
            || IsWindowVisible(fg) == 0
        {
            return Ok(false);
        }
        let mut class = [0u16; 128];
        let n = GetClassNameW(fg, class.as_mut_ptr(), class.len() as i32);
        if matches!(
            String::from_utf16_lossy(&class[..n as usize]).as_str(),
            "WorkerW" | "Progman" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
        ) {
            return Ok(false);
        }
        let mut rect = RECT::default();
        if GetWindowRect(fg, &mut rect) == 0 {
            return Ok(false);
        }
        let framed = GetWindowLongW(fg, GWL_STYLE) as u32 & WS_CAPTION == WS_CAPTION;
        Ok(covers_screen(rect, screen, framed && IsZoomed(fg) != 0))
    }
}

#[test]
fn same_monitor_fullscreen_only() {
    let screen = RECT {
        left: -1920,
        top: 0,
        right: 0,
        bottom: 1080,
    };
    assert!(covers_screen(screen, screen, false));
    assert!(!covers_screen(screen, screen, true));
    assert!(!covers_screen(
        RECT {
            bottom: 1040,
            ..screen
        },
        screen,
        false
    ));
    assert!(!covers_screen(
        RECT {
            left: 0,
            right: 1920,
            ..screen
        },
        screen,
        false
    ));
}
