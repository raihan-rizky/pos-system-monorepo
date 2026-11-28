import type { ReactElement, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProductCardPhoto } from "../ProductCardPhoto";

const state = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useState: (initial: unknown) => [
    state.value ?? initial,
    (value: unknown) => { state.value = value; },
  ],
}));

const placeholder = <span>Foto kategori</span>;
const options = {
  imageUrl: "https://assets.example.com/products/old.png",
  productId: "variant/1",
  alt: "Kertas",
  placeholder,
  className: "object-cover",
};

function imageProps(photo: ReactNode) {
  return (photo as ReactElement<{
    src: string;
    onError: () => void;
    loading: string;
  }>).props;
}

describe("ProductCardPhoto", () => {
  beforeEach(() => { state.value = undefined; });

  it.each([undefined, "25vw"])("retries a failed photo through a native image and then shows the placeholder (%s)", (sizes) => {
    const render = () => ProductCardPhoto({ ...options, sizes });
    const initial = imageProps(render());
    expect(initial.src).toBe(options.imageUrl);
    expect(initial.loading).toBe("lazy");
    initial.onError();

    const backup = render();
    expect((backup as ReactElement).type).toBe("img");
    expect(imageProps(backup).src).toBe("/api/products/variant%2F1/thumbnail");
    imageProps(backup).onError();

    expect(render()).toBe(placeholder);
  });

  it("shows the placeholder immediately when there is no photo", () => {
    expect(ProductCardPhoto({ ...options, imageUrl: undefined })).toBe(placeholder);
  });

  it("starts with the new photo when the source or owning product changes", () => {
    imageProps(ProductCardPhoto(options)).onError();
    const imageUrl = "https://assets.example.com/products/new.png";
    expect(imageProps(ProductCardPhoto({ ...options, imageUrl })).src).toBe(imageUrl);
    expect(imageProps(ProductCardPhoto({ ...options, productId: "different" })).src).toBe(options.imageUrl);
  });
});
