"use client";
export default function PrintButton() { return <button onClick={() => window.print()} className="print:hidden w-full rounded-lg border border-line py-3 text-sm">Save as PDF / Print</button>; }
