//! Whether the bytes of a file are on this disk. Reading one whose bytes are not waits for a download.

use std::fs::Metadata;

/// `SF_DATALESS` from `<sys/stat.h>`: the file's bytes are in the cloud, not on this disk.
#[cfg(target_os = "macos")]
const SF_DATALESS: u32 = 0x4000_0000;

/// Read from the entry's `lstat`, so the file itself is never opened.
#[cfg(target_os = "macos")]
pub fn is_only_in_the_cloud(metadata: &Metadata) -> bool {
    use std::os::macos::fs::MetadataExt;
    metadata.st_flags() & SF_DATALESS != 0
}

/// Windows marks a cloud-files placeholder whose bytes are not on this disk: offline, or recalled
/// from the cloud when opened or read. The attributes come from the directory listing, so the
/// file itself is never opened.
#[cfg(windows)]
pub fn is_only_in_the_cloud(metadata: &Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    says_only_in_the_cloud(metadata.file_attributes())
}

/// [`is_only_in_the_cloud`] of the attributes alone, for a folder read by its handle.
#[cfg(windows)]
pub(crate) fn says_only_in_the_cloud(attributes: u32) -> bool {
    const FILE_ATTRIBUTE_OFFLINE: u32 = 0x0000_1000;
    const FILE_ATTRIBUTE_RECALL_ON_OPEN: u32 = 0x0004_0000;
    const FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;
    attributes
        & (FILE_ATTRIBUTE_OFFLINE
            | FILE_ATTRIBUTE_RECALL_ON_OPEN
            | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS)
        != 0
}

#[cfg(not(any(target_os = "macos", windows)))]
pub fn is_only_in_the_cloud(_metadata: &Metadata) -> bool {
    false
}
