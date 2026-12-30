"use client";
import React, { useState, useEffect, useRef } from "react";
import { loadRazorpayScript } from "../utils/loadRazorpay";
import { useRouter } from "next/navigation";
import { apiClient } from "@/lib/api-client"; // ✅ same client as Navbar
import { verifyPaymentWithRecovery } from "@/lib/checkout-verify-client";

export type CheckoutItemType =
  | "product"
  | "course"
  | "reiki-service"
  | "astrology-service"
  | "yoga-service";

interface RazorpayResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: RazorpayResponse) => void;
  modal?: { ondismiss?: () => void };
  prefill: { name: string; email: string; contact?: string };
  notes?: Record<string, string | number | boolean>;
  theme?: { color: string };
}

interface RazorpayInstance {
  open: () => void;
}

interface RazorpayConstructor {
  new (options: RazorpayOptions): RazorpayInstance;
}
declare global {
  interface Window {
    Razorpay: RazorpayConstructor;
  }
}

interface User {
  firstName: string;
  lastName: string;
  email: string;
  isVerified: boolean;
}

interface CheckoutButtonProps {
  itemType: CheckoutItemType;
  itemId: string;
}

const CheckoutButton: React.FC<CheckoutButtonProps> = ({ itemType, itemId }) => {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const submittingRef = useRef(false);

  // ✅ Fetch current user via httpOnly cookie when component mounts
  useEffect(() => {
    const fetchUser = async () => {
      const res = await apiClient.getCurrentUser();
      if (res.success && res.user) {
        setUser(res.user);
      } else {
        setUser(null);
      }
    };
    fetchUser();
  }, []);

  const handlePayment = async () => {
    if (submittingRef.current) {
      return;
    }

    // ✅ Check login first
    if (!user) {
      router.push("/login");
      return;
    }

    if (!itemType || !itemId || !itemId.trim()) {
      alert("Unable to start checkout: invalid item.");
      return;
    }

    const razorpayPublicKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID?.trim();
    if (!razorpayPublicKey) {
      alert("Payment checkout is currently unavailable. Please contact support.");
      return;
    }

    submittingRef.current = true;

    try {
      const loaded = await loadRazorpayScript();
      if (!loaded) {
        submittingRef.current = false;
        alert("Razorpay SDK failed to load. Are you online?");
        return;
      }

      // ✅ Create Razorpay order using server-side authoritative pricing
      const orderRes = await fetch("/api/razorpay/order", {
        method: "POST",
        credentials: "include",
        headers: apiClient.getAuthHeaders(true),
        body: JSON.stringify({ itemType, itemId }),
      });

      if (orderRes.status === 401) {
        submittingRef.current = false;
        router.push("/login");
        return;
      }

      let orderData: {
        id?: string;
        amount?: number;
        currency?: string;
        error?: string;
      } | null = null;
      try {
        orderData = await orderRes.json();
      } catch {
        orderData = null;
      }

      if (
        !orderRes.ok ||
        !orderData?.id ||
        typeof orderData.amount !== "number" ||
        orderData.amount <= 0 ||
        !orderData.currency
      ) {
        submittingRef.current = false;
        alert(orderData?.error || "Failed to create payment order. Please try again.");
        return;
      }

      const verifiedOrderId = orderData.id;
      const verifiedOrderAmount = orderData.amount;
      const verifiedOrderCurrency = orderData.currency;

      const options: RazorpayOptions = {
        key: razorpayPublicKey,
        amount: verifiedOrderAmount,
        currency: verifiedOrderCurrency,
        name: "Celestial Healing",
        description: "Transaction",
        order_id: verifiedOrderId,
        modal: {
          ondismiss: () => {
            submittingRef.current = false;
          },
        },
        handler: async function (response) {
          try {
            const result = await verifyPaymentWithRecovery({
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_signature: response.razorpay_signature,
              amount: verifiedOrderAmount,
              user: {
                name: `${user.firstName} ${user.lastName}`,
                email: user.email,
              },
            });

            alert(result.message);

            if (result.status === "auth_failed") {
              router.push("/login");
            }
          } catch (error) {
            console.error("Verification error:", error);
            alert(
              "Payment verification is currently pending. Please do not pay again."
            );
          } finally {
            submittingRef.current = false;
          }
        },
        prefill: {
          name: `${user.firstName} ${user.lastName}`,
          email: user.email,
        },
        theme: { color: "#3399cc" },
      };

      const paymentObject = new window.Razorpay(options);
      paymentObject.open();
    } catch (error) {
      submittingRef.current = false;
      console.error("Checkout initiation error:", error);
      alert("Something went wrong while starting checkout.");
    }
  };

  return (
    <button onClick={handlePayment} className="w-full font-semibold cursor-pointer">
      Buy Now
    </button>
  );
};

export default CheckoutButton;
