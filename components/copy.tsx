"use client";
import { useState } from "react";

export function Copy({ text }: { text: string }) {
  const [said, setSaid] = useState("Copy");
  return (
    <button
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => setSaid("Copied"),
          () => setSaid("Could not copy. Select the text instead"),
        )
      }
    >
      <span role="status">{said}</span>
    </button>
  );
}
