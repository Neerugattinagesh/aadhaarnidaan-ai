/** "AadhaarNidaan AI" in the brand colours. Size is controlled by the parent's font size. */
export default function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-extrabold leading-none tracking-tight ${className}`}>
      <span className="text-[#F26B1D]">Aadhaar</span>
      <span className="text-[#0B2A66]">Nidaan</span> <span className="text-[#138808]">AI</span>
    </span>
  );
}
