import { StrictMode } from "react";
import { CurrencyProvider } from "@/features/currency/currency-provider";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { router, queryClient } from "@/app/router";
import { SessionProvider } from "@/features/auth/session";
import "@/app/styles.css";
import "@/app/utrippers.css";
import { ThemeProvider } from "@/app/theme";
import { CartProvider } from "@/features/bookings/cart-provider";

if (typeof window !== "undefined" && "Capacitor" in window) {
  void import("@/features/auth/native-auth")
    .then(({ initializeNativeAuth }) =>
      initializeNativeAuth((href) => router.navigate({ href, replace: true })),
    )
    .catch(() => {
      console.error("Could not initialize native authentication links.");
    });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <SessionProvider>
          <CurrencyProvider>
            <CartProvider>
              <RouterProvider router={router} />
            </CartProvider>
          </CurrencyProvider>
        </SessionProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
);
