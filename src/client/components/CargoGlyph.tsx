import type { CargoType } from '../../shared/api';

type CargoGlyphProps = {
  cargo: CargoType;
  size?: number;
};

export const CargoGlyph = ({ cargo, size = 26 }: CargoGlyphProps) => {
  const fill =
    cargo === 'heavy' ? '#DDA13B' : cargo === 'medium' ? '#F5EDE0' : '#A8DADC';
  const letter = cargo === 'light' ? 'L' : cargo === 'medium' ? 'M' : 'H';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className="shrink-0"
      aria-label={`${cargo} cargo`}
    >
      {cargo === 'light' && (
        <circle cx="16" cy="16" r="12" fill={fill} stroke="#0F2933" strokeWidth="2.5" />
      )}
      {cargo === 'medium' && (
        <polygon
          points="16,3 29,16 16,29 3,16"
          fill={fill}
          stroke="#0F2933"
          strokeWidth="2.5"
        />
      )}
      {cargo === 'heavy' && (
        <polygon
          points="16,3 27,9.5 27,22.5 16,29 5,22.5 5,9.5"
          fill={fill}
          stroke="#0F2933"
          strokeWidth="2.5"
        />
      )}
      <text
        x="16"
        y="17"
        textAnchor="middle"
        dominantBaseline="middle"
        fill="#0F2933"
        fontSize="13"
        fontWeight="900"
      >
        {letter}
      </text>
    </svg>
  );
};
