"use client"

import React, { useState, ReactNode } from 'react';
import { ChevronUpIcon } from 'lucide-react';
import WaveBackdrop from './WaveBackdrop';
import Reveal from './Reveal';

interface FAQItem {
  question: string;
  answer: string | ReactNode;
}

const ReikiFAQs = () => {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const toggleFAQ = (index: number) => {
    setOpenIndex(openIndex === index ? null : index);
  };

  const faqItems: FAQItem[] = [
    {
      question: 'What is Reiki certification?',
      answer: 'Reiki certification is a process that trains individuals in the practice of Reiki healing. It involves learning techniques to channel energy for healing purposes. Our courses are designed to provide comprehensive knowledge and hands-on experience.'
    },
    {
      question: 'How long is the course?',
      answer: 'The Reiki certification course typically spans several weeks, depending on the level of certification. Each level includes both theoretical and practical components. We offer flexible scheduling to accommodate your needs.'
    },
    {
      question: 'Is prior experience needed?',
      answer: 'No prior experience is necessary to begin our Reiki certification courses. We welcome beginners and those looking to deepen their practice. Our instructors provide guidance tailored to your skill level.'
    },
    {
      question: 'What materials are provided?',
      answer: 'Participants receive comprehensive course materials, including manuals and access to online resources. Additional tools, such as guided meditations and practice exercises, are also included. We ensure you have everything needed for a successful learning experience.'
    },
    {
      question: 'How do I enroll?',
      answer: 'Enrolling in our Reiki certification course is simple! You can sign up directly through our website or contact us for assistance. We\'re here to help you begin your journey.'
    }
  ];

  return (
    <div className="relative bg-gradient-to-b from-[#fbe8cb] via-[#fdf5e9] to-[#f6cf92] px-4 sm:px-8 pt-16 md:pt-20 pb-28 sm:pb-32 text-[#4a1a11] overflow-hidden">
      <WaveBackdrop variant="flowB" bottomColor="#f6cf92" />
      <div className="relative z-10 max-w-7xl mx-auto flex flex-col md:flex-row gap-10 md:gap-12 items-start">
        <Reveal variant="fadeLeft" className="md:w-1/3 text-center md:text-left">
          <div className="flex items-center justify-center md:justify-start gap-3 max-w-xs mx-auto md:mx-0 mb-3" aria-hidden="true">
            <svg viewBox="0 0 64 36" className="h-6 w-10 shrink-0 text-[#cf985c]">
              <path d="M32 3 C28 12, 27 21, 32 30 C37 21, 36 12, 32 3 Z" fill="currentColor" />
              <path d="M21 8 C20 17, 23 25, 30 31 C29 22, 26 14, 21 8 Z" fill="currentColor" fillOpacity="0.85" />
              <path d="M43 8 C38 14, 35 22, 34 31 C41 25, 44 17, 43 8 Z" fill="currentColor" fillOpacity="0.85" />
            </svg>
            <span className="h-px flex-1 bg-gradient-to-r from-[#4a1a11]/30 to-transparent" />
          </div>
          <h2 className="text-4xl sm:text-5xl md:text-6xl font-bold italic mb-4 text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>FAQs</h2>
          <p className="text-base md:text-lg text-[#4a1a11]/90 leading-relaxed">Find answers to your questions about our Reiki certification course and related services.</p>
          {/* <button className="border border-[#4A1A11] text-white py-2 px-6 bg-[#4A1A11] hover:bg-gray-800 transition-colors">
            Contact
          </button> */}
        </Reveal>

        <Reveal variant="fadeRight" delay={120} className="md:w-2/3 w-full space-y-3">
          {faqItems.map((item, index) => (
            <div
              key={index}
              className="rounded-2xl border border-[#4a1a11]/15 bg-[#fdf5e9]/90 px-5 sm:px-6 shadow-sm transition-shadow hover:shadow-md"
            >
              <button
                type="button"
                className="w-full py-4 sm:py-5 flex justify-between items-center text-left gap-4 cursor-pointer"
                onClick={() => toggleFAQ(index)}
                aria-expanded={openIndex === index}
              >
                <h2 className="text-base sm:text-lg font-semibold text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                  {item.question}
                </h2>
                <ChevronUpIcon
                  className={`h-5 w-5 shrink-0 text-[#541b0c] transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${openIndex === index ? '' : 'rotate-180'}`}
                />
              </button>
              <div
                className={`grid transition-[grid-template-rows,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  openIndex === index ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                }`}
              >
                <div className="overflow-hidden">
                  <p className="text-sm sm:text-base text-[#4a1a11]/85 leading-relaxed border-t border-[#4a1a11]/10 pt-3 pb-5">
                    {item.answer}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </Reveal>
      </div>
    </div>
  );
};

export default ReikiFAQs;