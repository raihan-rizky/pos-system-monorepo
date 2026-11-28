"use client";

import Image from "next/image";
import { useState, type ImgHTMLAttributes, type ReactNode } from "react";

interface ProductCardPhotoProps extends Pick<ImgHTMLAttributes<HTMLImageElement>, "loading" | "decoding"> {
  productId: string;
  imageUrl?: string | null;
  alt: string;
  placeholder: ReactNode;
  className: string;
  sizes?: string;
  blurDataURL?: string;
}

interface PhotoFailure {
  productId: string;
  source: string;
  next: "backup" | "placeholder";
}

export function ProductCardPhoto({
  productId,
  imageUrl,
  alt,
  placeholder,
  className,
  sizes,
  blurDataURL,
  loading = "lazy",
  decoding = "async",
}: ProductCardPhotoProps) {
  const source = imageUrl?.trim();
  const [failure, setFailure] = useState<PhotoFailure>();
  const next = failure?.productId === productId && failure.source === source
    ? failure.next
    : undefined;

  if (!source || next === "placeholder") return placeholder;

  if (next === "backup") {
    return (
      <img
        key="backup"
        src={`/api/products/${encodeURIComponent(productId)}/thumbnail`}
        alt={alt}
        className={className}
        loading={loading}
        decoding={decoding}
        onError={() => setFailure({ productId, source, next: "placeholder" })}
      />
    );
  }

  const onError = () => setFailure({ productId, source, next: "backup" });

  if (sizes) {
    return (
      <Image
        src={source}
        alt={alt}
        fill
        sizes={sizes}
        className={className}
        placeholder={blurDataURL ? "blur" : "empty"}
        blurDataURL={blurDataURL}
        loading={loading}
        decoding={decoding}
        onError={onError}
      />
    );
  }

  return <img key="public" src={source} alt={alt} className={className} loading={loading} decoding={decoding} onError={onError} />;
}
