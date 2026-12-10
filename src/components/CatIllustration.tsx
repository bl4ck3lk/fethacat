type CatIllustrationProps = {
  mood: 'waiting' | 'content'
}

export function CatIllustration({ mood }: CatIllustrationProps) {
  const content = mood === 'content'

  return (
    <svg
      className={`cat-illustration ${content ? 'cat-content' : 'cat-waiting'}`}
      viewBox="0 0 300 310"
      aria-hidden="true"
      focusable="false"
    >
      <g className="cat-lines" strokeLinejoin="round">
        <path
          className="cat-ink"
          d="M82 111 71 37l59 42c14-6 32-6 46 0l55-42-8 77c18 20 27 47 23 77-7 55-51 91-104 86-52-5-89-49-82-101 3-27 10-48 22-65Z"
        />
        <path className="cat-ear" d="m86 83-6-30 29 25ZM199 77l27-25-5 34Z" />

        {content ? (
          <>
            <path className="cat-eye-line" d="M92 138q24 21 48 0M166 138q24 21 48 0" />
            <path className="cat-cheek" d="M92 164q19 8 34 0M180 164q19 8 34 0" />
          </>
        ) : (
          <>
            <ellipse className="cat-eye" cx="116" cy="137" rx="25" ry="31" />
            <ellipse className="cat-eye" cx="190" cy="137" rx="25" ry="31" />
            <ellipse className="cat-pupil" cx="121" cy="142" rx="9" ry="14" />
            <ellipse className="cat-pupil" cx="185" cy="142" rx="9" ry="14" />
          </>
        )}

        <path className="cat-nose" d="m153 164-12 8 12 9 12-9Z" />
        <path className="cat-mouth" d="M153 180v12m0 0c-10 9-20 8-28 1m28-1c10 9 20 8 28 1" />
        <path
          className="cat-whiskers"
          d="M92 171 36 157m58 28-63-3m71 15-57 18M211 171l57-15m-59 29 63-4m-69 16 57 18"
        />
        <path className="cat-ink" d="M95 231c13-22 38-33 61-32 27 1 49 13 59 35l8 59H79Z" />
        <path className="cat-collar" d="M105 218c27 12 61 12 91 0l6 18c-31 16-70 16-103 0Z" />
        <path className="cat-bowl" d="M53 255h201l-14 47H67Z" />
        <path className={content ? 'cat-food cat-food-visible' : 'cat-food'} d="M70 267h167l-5 17H75Z" />
        <path className="cat-bowl-stripe" d="M63 274h181l-6 15H70Z" />
      </g>
    </svg>
  )
}
