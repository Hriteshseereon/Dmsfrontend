import React from "react";

// Shows a list of names that were typed into one field separated by commas
// ("PAWAL KUMAR JHUNJHUNWALLA, JAIPRAKASH JHUNJHUNWALL") with every name on its own line,
// so the column can stay narrow instead of stretching to the length of the whole text.
export default function StackedNames({ value, className = "text-amber-800" }) {
  const names = String(value ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (!names.length) return <span className={className}>-</span>;
  return (
    <span className={className}>
      {names.map((name, index) => (
        <div key={`${name}-${index}`}>{name}</div>
      ))}
    </span>
  );
}
