import { readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { chromium, expect } from "@playwright/test";
import { bundleReactHarness, web } from "../../product-stock-groups/__tests__/browser-harness.mjs";

const posPagePath = "app/(main)/pos/POSClientPage.tsx";
const posSource = await readFile(path.join(web, posPagePath), "utf8");
// Use the page's panel classes so the mobile test exercises its max height.
const [desktopPanel, mobilePanel] = Array.from(
  posSource.matchAll(/<div className="([^"]+)">\s*<CartSidebar\b/g),
  (match) => match[1],
);
if (!desktopPanel || !mobilePanel) throw new Error("POS cart panel wrappers not found");

const fixture = `
  import { useRef, useState } from "react";
  import { createRoot } from "react-dom/client";
  import { CartSidebar } from "./components/CartSidebar";
  import { useCart } from "./hooks/useCart";

  function App() {
    const cart = useCart({ userId: "kasir-uji", storeId: "toko-uji" });
    const nextProduct = useRef(1);
    const [mobileOpen, setMobileOpen] = useState(false);
    const addProduct = (number) => cart.addItem({
      id: String(number), name: "Produk uji " + number, price: 1000, stock: 20,
      unit: "pcs", categoryId: "test", categoryName: "Contoh",
    });
    const renderCart = () => <CartSidebar
      items={cart.items} totalItems={cart.totalItems} subtotal={cart.subtotal}
      onUpdateQuantity={cart.updateQuantity} onRemoveItem={cart.removeItem}
      onClearCart={cart.clearCart} onCheckout={() => {}} onClose={() => setMobileOpen(false)}
    />;

    return <>
      <main className="flex h-[100dvh] flex-col overflow-hidden">
        <div className="flex flex-1 overflow-hidden">
          <div className="flex-1">
            <button disabled={!cart.hasLoadedStorage} onClick={() => addProduct(nextProduct.current++)}>Tambah produk baru</button>
            <button disabled={!cart.hasLoadedStorage} onClick={() => addProduct(1)}>Tambah produk pertama lagi</button>
            <button className="lg:hidden" onClick={() => setMobileOpen(true)}>Buka keranjang</button>
          </div>
          <div className={${JSON.stringify(desktopPanel)}} data-testid="desktop-cart">{renderCart()}</div>
        </div>
      </main>
      {mobileOpen && <div className="lg:hidden fixed inset-0 z-[200] flex flex-col justify-end">
        <div className={${JSON.stringify(mobilePanel)}} data-testid="mobile-cart">{renderCart()}</div>
      </div>}
    </>;
  }

  createRoot(document.getElementById("root")).render(<App />);
`;

let browser;
let assets;
before(async () => {
  assets = await bundleReactHarness(fixture, [
    "components/CartSidebar.tsx",
    "features/pos-checkout/components/CartQuantityInput.tsx",
    "../../packages/ui/src/Button.tsx",
    "app/(main)/layout.tsx",
    posPagePath,
  ]);
  browser = await chromium.launch({ channel: "chrome", headless: true });
});
after(async () => { await browser?.close(); });

async function openFixture(viewport, isMobile = false) {
  const page = await browser.newPage({ viewport, isMobile, hasTouch: isMobile });
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>');
  await page.addStyleTag({ content: assets.css });
  await page.addScriptTag({ content: assets.script });
  return page;
}

async function addProducts(page, count) {
  const add = page.getByRole("button", { name: "Tambah produk baru" });
  for (let index = 0; index < count; index++) await add.click();
}

function quantity(cart, number) {
  return cart.getByRole("textbox", { name: `Jumlah Produk uji ${number}`, exact: true });
}

async function checkoutInView(cart) {
  await expect(cart.getByText("Subtotal", { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(cart.getByRole("button", { name: "Bayar" })).toBeInViewport({ ratio: 1 });
}

test("desktop reveals new rows in a long cart and keeps the list scrollable", async () => {
  const page = await openFixture({ width: 1200, height: 620 });
  try {
    const cart = page.getByTestId("desktop-cart");
    await addProducts(page, 11);
    await expect(quantity(cart, 11)).toBeInViewport({ ratio: 1 });
    await addProducts(page, 1);
    await expect(quantity(cart, 12)).toBeInViewport({ ratio: 1 });
    await checkoutInView(cart);

    await quantity(cart, 12).hover();
    await page.mouse.wheel(0, -5000);
    await expect(quantity(cart, 1)).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Tambah produk pertama lagi" }).click();
    await expect(quantity(cart, 1)).toHaveValue("2");
    await expect(quantity(cart, 1)).toBeInViewport({ ratio: 1 });
    await expect(quantity(cart, 12)).not.toBeInViewport();
    await checkoutInView(cart);
  } finally {
    await page.close();
  }
});

test("mobile can scroll to and update the last rows without moving checkout away", async () => {
  const page = await openFixture({ width: 390, height: 670 }, true);
  try {
    await addProducts(page, 12);
    await page.getByRole("button", { name: "Buka keranjang" }).click();
    const cart = page.getByTestId("mobile-cart");
    await checkoutInView(cart);
    await expect(quantity(cart, 1)).toBeInViewport({ ratio: 1 });
    await expect(quantity(cart, 12)).not.toBeInViewport();

    await quantity(cart, 1).hover();
    await page.mouse.wheel(0, 5000);
    await expect(quantity(cart, 11)).toBeInViewport({ ratio: 1 });
    await expect(quantity(cart, 12)).toBeInViewport({ ratio: 1 });
    await cart.getByRole("button", { name: "Tambah jumlah Produk uji 12", exact: true }).click();
    await expect(quantity(cart, 12)).toHaveValue("2");
    await checkoutInView(cart);
  } finally {
    await page.close();
  }
});
