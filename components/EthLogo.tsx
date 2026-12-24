/** Ether, drawn for Stock Port in the size of the other token logos. */
export default function EthLogo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="16" fill="#627eea" />
      <g fill="#fff">
        <path d="M16 5v8.200l7 3.100z" opacity=".6" />
        <path d="M16 5 9 16.300l7-3.100z" />
        <path d="M16 21.700V27l7-9.500z" opacity=".6" />
        <path d="M16 27v-5.300L9 17.500z" />
        <path d="m16 20.400 7-4.100-7-3.100z" opacity=".2" />
        <path d="m9 16.300 7 4.100v-7.200z" opacity=".6" />
      </g>
    </svg>
  );
}
