//! What macOS draws of an app by the folder it is packed in: its icon.

use std::path::Path;
use std::ptr;

use objc2::AllocAnyThread;
use objc2::rc::autoreleasepool;
use objc2_app_kit::{
    NSBitmapImageFileType, NSBitmapImageRep, NSDeviceRGBColorSpace, NSGraphicsContext, NSImage,
    NSWorkspace,
};
use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSString};

const ICON_SIDE: isize = 64;

pub(crate) fn icon(app: &Path) -> Option<Vec<u8>> {
    autoreleasepool(|_| {
        let path = NSString::from_str(app.to_str()?);
        png_of(&NSWorkspace::sharedWorkspace().iconForFile(&path))
    })
}

/// Drawn anew at one size: an icon of its own size is some hundred thousand bytes, and one macOS picks
/// has the size of the screen it is on.
pub(super) fn png_of(image: &NSImage) -> Option<Vec<u8>> {
    autoreleasepool(|_| {
        // SAFETY: without planes the bitmap holds its own memory, and four samples of eight bits with an
        // alpha are what the color space takes.
        let bitmap = unsafe {
            NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
                NSBitmapImageRep::alloc(),
                ptr::null_mut(),
                ICON_SIDE,
                ICON_SIDE,
                8,
                4,
                true,
                false,
                NSDeviceRGBColorSpace,
                0,
                0,
            )
        }?;
        // The context that is current belongs to this thread alone.
        NSGraphicsContext::saveGraphicsState_class();
        let context = NSGraphicsContext::graphicsContextWithBitmapImageRep(&bitmap);
        NSGraphicsContext::setCurrentContext(context.as_deref());
        image.drawInRect(NSRect::new(NSPoint::ZERO, bitmap.size()));
        NSGraphicsContext::restoreGraphicsState_class();
        // SAFETY: an empty dictionary holds no value of a wrong type.
        let png = unsafe {
            bitmap.representationUsingType_properties(
                NSBitmapImageFileType::PNG,
                &NSDictionary::new(),
            )
        }?;
        Some(png.to_vec())
    })
}
