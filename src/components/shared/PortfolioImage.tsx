"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";
import { cloudinaryLoader, canResize } from "@/lib/image-loader";

type Props = Omit<ImageProps, "src" | "loader" | "unoptimized"> & {
  src: string;
};

// The Services deployment doesn't expose Next's /_next/image endpoint.
export function PortfolioImage({ src, alt, onError, ...props }: Props) {
  const [failed, setFailed] = useState<string>();
  const resize = failed !== src && canResize(src);
  return (
    <Image
      {...props}
      src={src}
      alt={alt}
      loader={resize ? cloudinaryLoader : undefined}
      unoptimized={!resize}
      onError={resize ? () => setFailed(src) : onError}
    />
  );
}
