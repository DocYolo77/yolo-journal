"use client";

import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";

// Text field that starts as one line and grows with its content. Uses CSS
// field-sizing where the browser has it and measures scrollHeight otherwise.
// Works controlled (value) and uncontrolled (defaultValue).
export function GrowText({ className = "", onInput, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const element = ref.current;
    if (!element || (typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content"))) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight + 2}px`;
  };
  useLayoutEffect(fit, [props.value]);
  return <textarea ref={ref} rows={1} {...props} className={`review-grow ${className}`}
    onInput={(event) => { fit(); onInput?.(event); }} />;
}
