export function Campus() {
  return <svg className="center__campus" viewBox="0 0 540 182" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="campus-glass" x2="0" y2="1">
        <stop stopColor="#77a6ff" /><stop offset="1" stopColor="#b3d7ff" />
      </linearGradient>
      <pattern id="campus-window" width="20" height="23" patternUnits="userSpaceOnUse">
        <path fill="url(#campus-glass)" d="M0 0h13v16H0z" />
        <path fill="#4f7ed5" d="M0 0h13v2H0z" />
      </pattern>
      <g id="campus-tree">
        <path fill="#77b1db" d="M0 0C-33 0-13-61 0-61S34 0 0 0" />
        <path d="M0-39V8m0-30-7-6m7 11 8-9" fill="none" stroke="#3978a2" strokeWidth="2" />
      </g>
    </defs>
    <circle cx="379" cy="85" r="72" fill="#ffda97" />
    <path d="M97 75h135c-3-6-15-8-24-7 1-22-38-33-47-4-6-8-24-4-25 5-9-2-30-1-39 6M370 49h147c-11-7-23-7-31-6-2-16-18-24-30-13-12-29-45-16-46 7-10-2-25 0-40 12" fill="white" opacity=".8" />
    <path d="M0 182c57-11 106-57 178-36s117-32 164-23c81 16 148-50 198-47v106" fill="#cfdef9" />
    <path d="M62 182c33-7 62-22 113-24s104-24 199-12c69 8 116-36 166-36v72" fill="#a2c9f8" />
    <path d="M149 182v-70l105-17v87m83 0v-78l158 19v59" fill="#eaf4ff" />
    <path d="M147 117v-9l107-18v10m83 0v7l161 23v-9" fill="#4b73c8" />
    <path fill="url(#campus-window)" d="M160 114h93v68h-93zm180 1 140 19v48H340z" />
    <path fill="#b4cef7" d="M207 182v-63l31-7v70m106 0v-74l31 5v69" />
    <path fill="#f7faff" d="M232 182V78l56-30 56 30v104" />
    <path fill="#315da7" d="M220 80l68-39 68 39v5l-68-33-68 33zm9 39h118v5H229z" />
    <path fill="#5587d3" d="M243 132h12v50h-12zm78 0h12v50h-12zm-55 50v-24a22 22 0 0 1 44 0v24z" />
    <path d="M288 136v46m-22-20h44M288 42V18" fill="none" stroke="#e6f0ff" strokeWidth="2" />
    <path d="M288 42V17" stroke="#396494" strokeWidth="2" />
    <path d="M289 17q9-6 23 2v12q-11-6-23-2" fill="#f88772" />
    <circle cx="288" cy="88" r="19" stroke="#4362a4" strokeWidth="3" fill="#fff" />
    <path d="M288 75v13l9 5" stroke="#355486" strokeWidth="3" strokeLinecap="round" fill="none" />
    <use href="#campus-tree" x="152" y="175" /><use href="#campus-tree" x="184" y="190" />
    <use href="#campus-tree" x="454" y="169" /><use href="#campus-tree" x="507" y="163" />
    <path d="M80 182q30-26 58-13 39-21 79 4 12-7 35 9m132 0q13-26 46-16 26-24 49-6 22-19 61-8v30" fill="#6aa3bd" />
    <path d="M21 120c18-32 55-34 58-25s-26 9-9-12c22-26 36-27 50-32" fill="none" stroke="#377bdd" strokeDasharray="4 6" strokeLinecap="round" />
    <path d="M107 39l56-18-32 37-2-13" fill="#3462bd" />
    <path d="M129 45l34-24-26 31" fill="#669cf6" />
  </svg>
}
