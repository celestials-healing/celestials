export function loadRazorpayScript(): Promise<boolean> {
  if (typeof window !== "undefined" && typeof window.Razorpay === "function") {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      if (existing.dataset.status === "error") {
        existing.remove();
      } else {
        existing.addEventListener("load", () => resolve(true), { once: true });
        existing.addEventListener("error", () => resolve(false), { once: true });
        return;
      }
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => {
      script.dataset.status = "loaded";
      resolve(true);
    };
    script.onerror = () => {
      script.dataset.status = "error";
      resolve(false);
    };
    document.body.appendChild(script);
  });
}
