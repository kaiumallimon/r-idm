//! Free-space check and Windows sparse marking.
//!
//! Scattered positional writes into a `set_len` file can make NTFS
//! zero-fill unwritten ranges (extra disk writes). Marking the file
//! sparse before sizing it avoids that; sparse files do not reserve
//! space, so a free-space check runs first and fails fast with a
//! clear message instead of dying mid-download.

use std::path::Path;

pub fn free_bytes_at(path: &Path) -> Option<u64> {
    let mut dir = if path.is_dir() { path.to_path_buf() } else { path.parent()?.to_path_buf() };
    while !dir.exists() {
        if !dir.pop() {
            return None;
        }
    }
    free_bytes(&dir)
}

#[cfg(unix)]
fn free_bytes(path: &Path) -> Option<u64> {
    use std::os::unix::ffi::OsStrExt;
    let c_path = std::ffi::CString::new(path.as_os_str().as_bytes()).ok()?;
    // SAFETY: statvfs writes into the zeroed struct; c_path valid.
    let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
    if unsafe { libc::statvfs(c_path.as_ptr(), &mut stat) } != 0 {
        return None;
    }
    Some(stat.f_bavail as u64 * stat.f_frsize as u64)
}

#[cfg(windows)]
fn free_bytes(path: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let (mut free_to_caller, mut total, mut free) = (0u64, 0u64, 0u64);
    // SAFETY: wide is NUL-terminated; out-pointers are valid locals.
    let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut free_to_caller, &mut total, &mut free) };
    if ok == 0 {
        None
    } else {
        Some(free_to_caller)
    }
}

#[cfg(not(any(unix, windows)))]
fn free_bytes(_path: &Path) -> Option<u64> {
    None
}

/// Fail before starting when the disk cannot hold the remaining
/// bytes. Unknown free space (unsupported platform) never blocks.
pub fn ensure_free_space(dest: &Path, total: u64) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let existing = std::fs::metadata(dest).map(|m| m.len()).unwrap_or(0);
    let needed = total.saturating_sub(existing);
    if needed == 0 {
        return Ok(());
    }
    if let Some(free) = free_bytes_at(dest) {
        if free < needed {
            return Err(format!(
                "not enough disk space: need {} MB more, {} MB free",
                needed / (1024 * 1024),
                free / (1024 * 1024)
            )
            .into());
        }
    }
    Ok(())
}

/// Mark a freshly created file sparse (Windows/NTFS). Best effort:
/// failure only loses the zero-fill avoidance, never the download.
#[cfg(windows)]
pub fn mark_sparse(file: &std::fs::File) {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::System::IO::DeviceIoControl;
    use windows_sys::Win32::System::Ioctl::FSCTL_SET_SPARSE;
    let mut returned: u32 = 0;
    // SAFETY: handle is valid for the call; no input/output buffers.
    unsafe {
        DeviceIoControl(
            file.as_raw_handle() as _,
            FSCTL_SET_SPARSE,
            std::ptr::null(),
            0,
            std::ptr::null_mut(),
            0,
            &mut returned,
            std::ptr::null_mut(),
        );
    }
}

#[cfg(not(windows))]
pub fn mark_sparse(_file: &std::fs::File) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn free_space_check() {
        let dir = std::env::temp_dir();
        assert!(free_bytes_at(&dir).map(|f| f > 0).unwrap_or(true));
        // Absurd size must fail when free space is known.
        if free_bytes_at(&dir).is_some() {
            assert!(ensure_free_space(&dir.join("ridm-huge.bin"), u64::MAX / 2).is_err());
        }
        assert!(ensure_free_space(&dir.join("ridm-small.bin"), 1024).is_ok());
    }
}
