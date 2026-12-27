/** The two pieces of the Ruwa "R", drawn in a 1000 x 1000 box. */
export function RuwaR() {
  return (
    <>
      <path d="M216 207H590A200 200 0 0 1 635 605L790 815H620L372 488H575A73.500 73.500 0 0 0 575 341H256L216 293Z" />
      <path d="M216 341H256L362 478V815H216Z" />
    </>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <svg viewBox="0 0 1000 1000" aria-hidden="true">
        <rect width="1000" height="1000" rx="210" fill="#003d12" />
        <g fill="#ff8c00">
          <RuwaR />
        </g>
      </svg>
      Ruwa
    </span>
  );
}
