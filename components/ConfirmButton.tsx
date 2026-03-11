"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

type ConfirmButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  message: string;
  children: ReactNode;
};

export default function ConfirmButton({ message, children, onClick, type = "submit", ...props }: ConfirmButtonProps) {
  return (
    <button
      {...props}
      type={type}
      onClick={(event) => {
        if (!window.confirm(message)) {
          event.preventDefault();
          return;
        }

        onClick?.(event);
      }}
    >
      {children}
    </button>
  );
}
