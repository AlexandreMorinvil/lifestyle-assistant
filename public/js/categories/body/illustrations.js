// @ts-check
// The drawings of Body: a person on the scale, the scale with a phone, and the figure of the segment maps.
import { html } from '../../core/dom.js';

/**
 * A person on the scale, holding its handle.
 * @param {string} id Unique on the page: gradients are looked up by id.
 */
export const stance = (id) => html`<svg class="body-stance" aria-hidden="true" viewBox="0 0 168 228" fill="none">
  <defs>
    <linearGradient id="${id}-shirt" x2="1" y2="1">
      <stop stop-color="#83f4dc"/><stop offset="1" stop-color="#35bda9"/>
    </linearGradient>
    <linearGradient id="${id}-platform" x2="0" y2="1">
      <stop stop-color="#fff"/><stop offset="1" stop-color="#cecff7"/>
    </linearGradient>
  </defs>
  <ellipse cx="88" cy="207" rx="69" ry="13" fill="#26185b" opacity=".19"/>
  <path d="m30 199 67-16 49 15v6q0 3-5 4l-64 13-44-13q-4-1-3-9" fill="#302b59"/>
  <path d="m34 196 64-14 45 13q7 3-1 6l-64 14-45-13q-8-3 1-6" fill="url(#${id}-platform)"/>
  <path d="m45 198 15-3 14 4-14 4zm41 9 13-4 12 3-14 4zm5-19 10-2 13 4-10 2z" fill="#999bc9"/>
  <path d="M89 169v20q-4 4-16 6c-7 1-8 5-1 6q11 1 27-5l-1-26" fill="#cf8169"/>
  <path d="m110 173-4 23-15 6q-7 4 2 5 11 1 24-5l2-30" fill="#f1ae89"/>
  <path d="M81 101c-2 21 3 35 3 47l1 36q7 4 16 0l6-73" fill="#252440"/>
  <path d="M85 100q11 8 37 0c7 22-2 40 0 53 0 13-2 25-3 37q-9 2-15-1l-2-38-7-29-9-8" fill="#373554"/>
  <path d="m92 55-27 27-29 18 6 9 32-15 26-24" fill="#ce8069"/>
  <path d="M87 28q5 14-2 19l15 17 12-15q-11-4-10-24" fill="#dc8e71"/>
  <path d="M80 18q-3 21 6 23c9 2 20-7 20-16l-4-13" fill="#f9ba96"/>
  <path d="M86 20q-12 4-11-6c1-6 7-11 17-10 17 0 25 17 11 31l-4-8q-3-3-3 2l-2-9z" fill="#262442"/>
  <circle cx="99" cy="26" r="4" fill="#f9ba96"/>
  <path d="m86 45 8 7 14-6c15 6 18 20 15 39l1 22q-28 7-45-3l4-29-9-8q4-14 12-22" fill="url(#${id}-shirt)"/>
  <path d="M88 45q5 8 18 1M87 97l16 4" stroke="#248f89" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M114 66 91 92l-33 17q-6 8 5 11l35-17 27-26" fill="#f9ba96"/>
  <path d="M110 52q16-3 18 20l-8 11-19-11z" fill="#64e0c7"/>
  <path d="M46 111q-9 38 13 89" stroke="#39345c" stroke-width="2.5"/>
  <path d="m22 101 54 18" stroke="#363556" stroke-width="9" stroke-linecap="round"/>
  <path d="m26 102 46 15" stroke="#ebecff" stroke-width="8" stroke-linecap="round"/>
  <path d="m36 102-2 3m28 6-2 4" stroke="#f2a983" stroke-width="11" stroke-linecap="round"/>
</svg>`;

/** The scale and a phone. `data-step` of the measuring panel decides which parts show. */
export const platform = () => html`<svg class="body-platform" viewBox="0 0 244 140" aria-hidden="true">
  <defs>
    <linearGradient id="body-glass" x2="1" y2="1"><stop stop-color="#59577c"/><stop offset="1" stop-color="#292842"/></linearGradient>
    <path id="body-foot" d="M16 18C10 15 2 20 3 32Q4 39 8 46C12 55 8 66 10 72Q13 81 22 78Q29 76 27 66C23 53 20 49 27 37C33 27 28 21 16 18"/>
    <g id="body-print" fill="#ffc9a7"><use href="#body-foot"/>
      <ellipse cx="25" cy="11" rx="5" ry="7"/><ellipse cx="15" cy="10" rx="3.4" ry="5"/><ellipse cx="8" cy="13" rx="3" ry="4"/><ellipse cx="3" cy="18" rx="2.5" ry="3.5"/><ellipse cy="24" rx="2.2" ry="3"/>
    </g>
  </defs>
  <g class="is-device">
    <rect x="7" y="19" width="109" height="109" rx="20" fill="#282640" opacity=".2"/>
    <rect x="7" y="15" width="109" height="109" rx="20" fill="url(#body-glass)"/>
    <g fill="#9b9abd"><circle cx="31" cy="46" r="13"/><circle cx="92" cy="46" r="13"/><circle cx="31" cy="96" r="13"/><circle cx="92" cy="96" r="13"/></g>
    <rect x="44" y="24" width="35" height="14" rx="3" fill="#80ead6"/>
    <path d="M53 31h4m3 0h4m3 0h4" stroke="#25534f" stroke-width="2"/>
    <g class="is-feet"><use href="#body-print" transform="translate(12 30) rotate(-6 15 40)"/><use href="#body-print" transform="translate(111 30) scale(-1 1) rotate(-6 15 40)"/></g>
  </g>
  <g class="is-phone">
    <rect x="178" y="19" width="62" height="101" rx="10" fill="#393952"/>
    <rect x="182" y="23" width="54" height="93" rx="7" fill="#fff"/>
    <rect x="193" y="53" width="32" height="32" rx="10" fill="var(--accent)"/>
    <path d="m198 65 6 10 5-10 5 10 6-10" stroke="white" fill="none" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M202 111h14" stroke="#9596b1" stroke-width="2" stroke-linecap="round"/>
    <path d="M124 69h46" stroke="currentColor" stroke-width="4" stroke-dasharray="1 8" stroke-linecap="round"/>
    <g class="is-alert"><circle cx="147" cy="69" r="15" fill="#bf475c"/><path d="M147 60v10m0 6v.2" stroke="white" stroke-width="3.5" stroke-linecap="round"/></g>
  </g>
</svg>`;

/** Where each region's marker sits and where its leader line goes: `[x, y, elbowX, elbowY, endX]`. */
const ANCHORS = [
  [99, 83, 70, 58, 61],
  [181, 83, 210, 58, 219],
  [121, 224, 75, 255, 61],
  [159, 224, 205, 255, 219],
  [140, 137, 80, 155, 61],
];

/**
 * The figure of a segment map, with a marker on each region that has a value.
 * @param {string} id
 * @param {(i: number) => boolean} hasValue By index in `BODY_PARTS`.
 */
export const segmentFigure = (id, hasValue) => html`<svg class="body-figure" viewBox="0 0 280 310" aria-hidden="true">
  <defs><path id="${id}" d="M140 6 C125 6 122 17 124 31 Q121 31 124 41 L127 43 Q128 48 131 50 L130 57 C127 62 107 61 102 71 C97 81 99 87 95 100 L92 118 Q84 133 83 161 L79 174 Q78 190 84 191 L88 184 L88 175 Q93 186 94 178 L91 163 Q94 146 102 125 L112 95 Q119 115 117 133 C114 148 108 158 110 179 Q111 197 117 216 C119 223 113 234 118 255 L125 287 Q125 291 116 297 Q112 303 132 302 Q137 302 135 292 L135 273 Q139 250 135 229 C135 218 141 198 139 176 L140 170 Z"/></defs>
  <use href="#${id}"/><use href="#${id}" transform="translate(280 0) scale(-1 1)"/>
  ${ANCHORS.map(([x, y, elbowX, elbowY, endX], i) =>
    hasValue(i)
      ? html`<path d="M${x} ${y} L${elbowX} ${elbowY} H${endX}" class="is-leader"/><circle cx="${x}" cy="${y}" r="5" class="is-marker"/>`
      : '',
  )}
</svg>`;
