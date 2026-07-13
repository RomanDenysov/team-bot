"use client";

import type { ReactNode } from "react";

interface ButtonProps {
  appName: string;
  children: ReactNode;
  className?: string;
}

export const Button = ({ children, className, appName }: ButtonProps) => (
  <button
    className={className}
    onClick={() => {
      console.info(`Hello from your ${appName} app!`);
    }}
    type="button"
  >
    {children}
  </button>
);
