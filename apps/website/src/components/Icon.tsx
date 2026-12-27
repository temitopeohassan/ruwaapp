const paths = {
  airtime: 'M8 2.500h8a1.500 1.500 0 0 1 1.500 1.500v16a1.500 1.500 0 0 1-1.500 1.500H8A1.500 1.500 0 0 1 6.500 20V4A1.500 1.500 0 0 1 8 2.500ZM10.500 18.500h3',
  data: 'M2.500 9.500a14 14 0 0 1 19 0M5.800 13a9.200 9.200 0 0 1 12.400 0M9.100 16.400a4.400 4.400 0 0 1 5.800 0M12 19.800v.01',
  electricity: 'M13.500 2.500 5.500 13.500h5.500l-1 8 8.500-11.500H13Z',
  tv: 'M3 5h18v12.500H3ZM8.500 21h7',
  in: 'M18 6 6.500 17.500M6.500 8.500v9h9',
  back: 'M19 12H5.500M11.500 6l-6 6 6 6',
  check: 'm5 12.500 4.800 4.800L19.500 7.500',
  erase: 'M8.500 5.500h12v13h-12L3 12ZM12 9.500l5 5M17 9.500l-5 5',
};

export type IconName = keyof typeof paths;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
