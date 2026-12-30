import type { ImageLoaderProps } from "next/image";

// Only transform plain, versioned uploads. Preserve signed URLs, existing
// transformations, animations and other providers exactly as supplied.
export function canResize(src: string) {
  return /^https:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\/v\d+\/[\w/-]+\.(?:jpe?g|png|webp)$/i.test(
    src,
  );
}

export function cloudinaryLoader({ src, width }: ImageLoaderProps) {
  return src.replace(
    "/image/upload/",
    `/image/upload/f_auto,q_auto,w_${width},c_limit/`,
  );
}
