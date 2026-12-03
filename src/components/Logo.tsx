/** The Spicy Al chili, with a pair of eighth notes behind it. */
export function Logo({ size }: { size: number }) {
  return (
    <img
      className="logo"
      src={`${import.meta.env.BASE_URL}favicon.svg`}
      width={size}
      height={size}
      alt=""
    />
  )
}
