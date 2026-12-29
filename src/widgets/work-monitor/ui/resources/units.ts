const BYTES_PER_GB = 1024 ** 3;
/** Of memory, which macOS counts in powers of two. */
export const gigabytes = (bytes: number): number => bytes / BYTES_PER_GB;

/** `null` below 0.1 GB, which one decimal cannot tell. */
export const memoryText = (bytes: number | null): string | null => (bytes === null || gigabytes(bytes) < 0.1 ? null : `${gigabytes(bytes).toFixed(1)} GB`);

const BYTES_PER_DISK_GB = 1_000_000_000;
/** Of a disk, which macOS counts in powers of ten, as Rust's rules for clearing do. */
export const diskGigabytes = (bytes: number): number => bytes / BYTES_PER_DISK_GB;
