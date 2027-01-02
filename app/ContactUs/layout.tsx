import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Contact Us',
  description:
    'Get in touch with Celestials Healing for Reiki sessions, astrology consultations, yoga inquiries, or customer support.',
};

export default function ContactUsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
