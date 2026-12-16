'use strict';

/**
 * 菜品卡通插画（与 prototype/customer.html 的 dishArt 同源，脚本抽取，勿手改）。
 * dishArtSvg(kind) 返回 160x160 的 SVG 字符串，由 scripts/gen-dishes.js 写入两套小程序 assets。
 */
  function dishArt(kind){
    const E = encodeURIComponent;
    const spark = (c) => `<circle cx="26" cy="30" r="5" fill="${c}" opacity=".5"/><circle cx="136" cy="42" r="6" fill="${c}" opacity=".42"/><circle cx="132" cy="126" r="4" fill="${c}" opacity=".45"/><circle cx="22" cy="118" r="3" fill="${c}" opacity=".35"/>`;
    const steam = `<path d="M64 42c-6-8 6-10 0-18M82 38c-6-8 6-10 0-18M100 42c-6-8 6-10 0-18" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" opacity=".85"/>`;
    const eggTop = `<g transform="rotate(-8 84 60)"><ellipse cx="84" cy="60" rx="25" ry="15" fill="#FFFEF6" stroke="#F3E2C8" stroke-width="2"/><circle cx="87" cy="59" r="10" fill="#FFC53D"/><circle cx="84" cy="55" r="3.2" fill="#FFE08A"/></g>`;
    const charsiu = `<g transform="rotate(-10 98 62)"><rect x="86" y="49" width="32" height="10" rx="5" fill="#D96A4B"/><rect x="90" y="58" width="34" height="10" rx="5" fill="#E27B5B"/><rect x="84" y="67" width="36" height="10" rx="5" fill="#C9563A"/><path d="M92 53h16M95 62h16M90 71h18" stroke="#F7C7B4" stroke-width="2.4" stroke-linecap="round" opacity=".8"/></g>`;
    const duckTop = `<g transform="translate(72 66) rotate(-18)"><path d="M-24 6 C-28 -6 -12 -10 -4 -4 L4 6 C12 0 22 4 18 14 C8 16 -6 12 -16 18 C-26 22 -30 14 -24 6 Z" fill="#A65B2C"/><path d="M-16 6 q8 4 14 0" stroke="#D18B55" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M-4 6 q6 -6 10 -2" stroke="#D18B55" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="-14" cy="-2" r="3" fill="#E7B08B"/></g>`;
    const beefTop = `<g><rect x="60" y="48" width="23" height="19" rx="6" fill="#8C4B2C"/><rect x="86" y="52" width="25" height="19" rx="6" fill="#A15A36"/><rect x="74" y="65" width="23" height="17" rx="6" fill="#7A3F25"/><circle cx="69" cy="56" r="3" fill="#C9865F" opacity=".8"/><circle cx="96" cy="60" r="3" fill="#C9865F" opacity=".75"/></g>`;
    const bowl = (broth, noodle, topping, withSteam, dry) => `
      <ellipse cx="80" cy="132" rx="42" ry="7" fill="#7A3E18" opacity=".12"/>
      ${withSteam ? steam : ''}
      <path d="M28 78 C30 111 50 128 80 128 C110 128 130 111 132 78 Z" fill="#FFFDF9" stroke="#EFE2D3" stroke-width="2.5"/>
      <path d="M37 108 Q80 124 123 108" fill="none" stroke="#F26B43" stroke-width="4" stroke-linecap="round" opacity=".5"/>
      <ellipse cx="80" cy="78" rx="54" ry="14" fill="#FFFFFF" stroke="#EFE2D3" stroke-width="2.5"/>
      <ellipse cx="80" cy="78" rx="46" ry="10.5" fill="${dry ? '#B8572F' : broth}"/>
      <clipPath id="s"><ellipse cx="80" cy="78" rx="45" ry="9.8"/></clipPath>
      <g clip-path="url(#s)" fill="none" stroke="${noodle}" stroke-width="4.2" stroke-linecap="round">
        <path d="M34 76 q11 -6 22 0 t22 0 t22 0 t22 0"/>
        <path d="M36 82 q11 -6 22 0 t22 0 t22 0 t22 0"/>
        <path d="M40 87 q10 -5 20 0 t20 0 t20 0 t22 0" opacity=".85"/>
      </g>
      <g>
        <circle cx="46" cy="74" r="3" fill="#6FB35B"/><circle cx="58" cy="85" r="2.6" fill="#6FB35B"/>
        <circle cx="111" cy="74" r="2.8" fill="#5FA650"/><circle cx="98" cy="87" r="2.5" fill="#6FB35B"/>
        <circle cx="68" cy="88" r="3" fill="#FFD15C"/><circle cx="102" cy="83" r="2.7" fill="#FFD15C"/>
        <circle cx="53" cy="81" r="2.2" fill="#E24B3C"/><circle cx="119" cy="80" r="2.2" fill="#E24B3C"/>
      </g>
      ${topping || ''}`;
    const plate = `<ellipse cx="80" cy="117" rx="55" ry="20" fill="#FFFDF9" stroke="#EFE2D3" stroke-width="2.5"/><ellipse cx="80" cy="114" rx="40" ry="11.5" fill="#FBF4EA"/>`;
    const cup = (liquid, straw, icon) => `
      <ellipse cx="80" cy="136" rx="32" ry="6" fill="#7A3E18" opacity=".12"/>
      <path d="M48 46 L112 46 L103 129 Q80 138 57 129 Z" fill="${liquid}" stroke="#F0E3D4" stroke-width="2.5"/>
      <path d="M56 58 L60 118" stroke="#FFFFFF" stroke-width="5" opacity=".35" stroke-linecap="round"/>
      <rect x="42" y="34" width="76" height="16" rx="8" fill="#FFFFFF" stroke="#F0E3D4" stroke-width="2.5"/>
      <path d="M92 34 L102 12" stroke="${straw}" stroke-width="6" stroke-linecap="round"/>
      <circle cx="80" cy="90" r="23" fill="#FFFFFF" opacity=".93"/>
      ${icon}
      <rect x="44" y="52" width="14" height="14" rx="4" fill="#FFFFFF" opacity=".35" transform="rotate(12 51 59)"/>
      <rect x="96" y="78" width="12" height="12" rx="4" fill="#FFFFFF" opacity=".3" transform="rotate(12 102 84)"/>`;
    const plumIcon = `<circle cx="80" cy="90" r="11" fill="#B23A48"/><circle cx="76" cy="86" r="3.2" fill="#E27783"/><path d="M80 78 q6 -5 10 -2" stroke="#5D8A4A" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
    const soyIcon = `<ellipse cx="73" cy="88" rx="7" ry="10" fill="#F2E3BD" stroke="#D8BB84" stroke-width="2"/><ellipse cx="88" cy="94" rx="7" ry="10" fill="#EDD9AE" stroke="#D8BB84" stroke-width="2"/>`;
    const mungIcon = `<path d="M71 95 q8 -20 20 -14 q11 6 2 20 q-14 4 -22 -6z" fill="#8AB75D"/><path d="M77 93 q7 -9 12 -7" stroke="#D7EBC2" stroke-width="3" fill="none" stroke-linecap="round"/>`;
    const cornIcon = `<g fill="#F5B82E"><circle cx="73" cy="84" r="6"/><circle cx="86" cy="84" r="6"/><circle cx="80" cy="94" r="6"/><circle cx="68" cy="94" r="5"/><circle cx="91" cy="94" r="5"/></g><path d="M67 86 q-9 10 -4 17" stroke="#6FB35B" stroke-width="4" fill="none" stroke-linecap="round"/>`;
    const jellyIcon = `<g fill="#8A5238"><rect x="67" y="81" width="13" height="13" rx="3"/><rect x="82" y="85" width="13" height="13" rx="3"/><rect x="74" y="94" width="13" height="11" rx="3"/></g>`;
    const beanIcon = `<circle cx="75" cy="91" r="7" fill="#F6E7BE" stroke="#D8BB84" stroke-width="2"/><circle cx="88" cy="86" r="6" fill="#F1DCAB" stroke="#D8BB84" stroke-width="2"/><path d="M76 82 q2 -5 0 -7" stroke="#6FB35B" stroke-width="3" fill="none" stroke-linecap="round"/>`;
    const combo = (drink, icon) => `
      <rect x="14" y="98" width="132" height="39" rx="16" fill="#FFFDF9" stroke="#F0E3D4" stroke-width="2.5"/>
      <rect x="26" y="106" width="108" height="6" rx="3" fill="#F4E8DA"/>
      <g transform="translate(4 40) scale(.56)">${bowl('#F2643D', '#FFE3A6', eggTop, false)}</g>
      <g transform="translate(94 66) scale(.42)">${cup(drink, '#F26B43', icon)}</g>
      <circle cx="135" cy="106" r="13" fill="#F2C052" stroke="#E0A63A" stroke-width="2"/>
      <circle cx="135" cy="106" r="4.5" fill="#E0A63A" opacity=".65"/>`;
    let bg = '#FFF1E4', accent = '#F6A377', body = '';
    switch (kind) {
      case 'plain': bg = '#FFF1E4'; accent = '#F6A377'; body = bowl('#F2643D', '#FFE3A6', '', true, false); break;
      case 'egg': bg = '#FFF4DC'; accent = '#F5B85C'; body = bowl('#F2643D', '#FFE3A6', eggTop, true, false); break;
      case 'dry': bg = '#F0F6EA'; accent = '#9CC48A'; body = bowl('#B8572F', '#FFE0A0', '', false, true); break;
      case 'charsiu': bg = '#FDECE6'; accent = '#E58E78'; body = bowl('#F2643D', '#FFE3A6', charsiu, true, false); break;
      case 'duck': bg = '#FFF3E6'; accent = '#D9A06A'; body = bowl('#F2643D', '#FFE3A6', duckTop, true, false); break;
      case 'beef': bg = '#FFF1E8'; accent = '#C98D6E'; body = bowl('#F2643D', '#FFE3A6', beefTop, true, false); break;
      case 'double': bg = '#FFF6E8'; accent = '#F2A45E'; body = bowl('#F2643D', '#FFE3A6', eggTop + charsiu, true, false); break;
      case 'snackDuck': bg = '#F6F0FF'; accent = '#B79AD9'; body = plate + `<g transform="translate(80 82)"><g transform="rotate(-18)"><path d="M-34 10 C-38 -8 -18 -16 -4 -8 L10 6 C20 -2 34 2 30 16 C16 20 -8 16 -24 24 C-38 30 -44 18 -34 10 Z" fill="#A65B2C"/><path d="M-22 10 q10 4 18 0M-6 -4 q6 8 2 14" stroke="#D18B55" stroke-width="3.5" fill="none" stroke-linecap="round"/></g><g transform="translate(10 20) scale(.8) rotate(12)"><path d="M-30 10 C-34 -8 -14 -16 0 -8 L12 6 C22 -2 34 3 30 16 C14 18 -8 14 -22 22 C-34 26 -38 16 -30 10 Z" fill="#B86A36"/></g></g>`; break;
      case 'snackTofu': bg = '#FFF5E0'; accent = '#E8BC6A'; body = plate + `<g fill="none" stroke-linecap="round"><path d="M42 70 q30 -14 70 6" stroke="#F0C04C" stroke-width="16"/><path d="M52 88 q30 10 62 -8" stroke="#E8AE38" stroke-width="16"/><path d="M48 102 q28 2 58 -4" stroke="#F2C75E" stroke-width="13"/><path d="M52 66 q28 -9 56 2M62 84 q24 5 48 -6" stroke="#FBE3A4" stroke-width="3.5" opacity=".8"/></g>`; break;
      case 'snackEgg': bg = '#FFF7E8'; accent = '#E2BE8B'; body = plate + `<g><ellipse cx="62" cy="86" rx="24" ry="28" fill="#9E5C30"/><ellipse cx="89" cy="92" rx="23" ry="26" fill="#8C4B24"/><path d="M48 74 q10 -10 22 -6" stroke="#D4945E" stroke-width="4" fill="none" stroke-linecap="round" opacity=".8"/><path d="M78 82 q10 -8 18 -2" stroke="#C98452" stroke-width="4" fill="none" stroke-linecap="round" opacity=".75"/></g>`; break;
      case 'snackWing': bg = '#FFF1E4'; accent = '#DBA478'; body = plate + `<g transform="translate(80 82) rotate(-10)"><path d="M-36 6 C-34 -18 -10 -26 14 -14 C30 -6 36 8 30 18 C14 8 -2 12 -16 20 C-28 26 -38 20 -36 6 Z" fill="#A65B2C"/><path d="M-24 -12 C-6 -18 12 -12 22 -2" stroke="#D18B55" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M-26 6 C-8 0 10 2 24 12" stroke="#8B451F" stroke-width="3" fill="none" stroke-linecap="round" opacity=".6"/></g>`; break;
      case 'oilTofu': bg = '#FFF6E3'; accent = '#E9BE70'; body = plate + `<g><rect x="41" y="60" width="43" height="38" rx="12" fill="#F2C052" stroke="#E0A63A" stroke-width="2"/><rect x="78" y="72" width="42" height="36" rx="12" fill="#EAB444" stroke="#D99A2B" stroke-width="2"/><circle cx="58" cy="77" r="2.6" fill="#C9872A"/><circle cx="70" cy="88" r="2.2" fill="#C9872A"/><circle cx="96" cy="86" r="2.6" fill="#C9872A"/><circle cx="106" cy="98" r="2.2" fill="#C9872A"/></g>`; break;
      case 'snackBamboo': bg = '#F5F7E8'; accent = '#B8C67E'; body = plate + `<g fill="none" stroke-linecap="round"><path d="M40 72 q20 -14 50 -2 t38 4" stroke="#F3E0A0" stroke-width="9"/><path d="M42 87 q22 8 44 -2 t42 0" stroke="#EBD284" stroke-width="9"/><path d="M50 101 q20 -4 40 2 t30 -4" stroke="#F7E8B8" stroke-width="9"/></g><g><circle cx="62" cy="76" r="3" fill="#E24B3C"/><circle cx="100" cy="92" r="2.5" fill="#E24B3C"/><circle cx="78" cy="98" r="2.2" fill="#6FB35B"/></g>`; break;
      case 'crispyPork': bg = '#FDEEE2'; accent = '#E0A06E'; body = plate + `<g><rect x="40" y="64" width="35" height="31" rx="7" fill="#D9954A"/><rect x="78" y="60" width="39" height="33" rx="7" fill="#C58138"/><rect x="60" y="86" width="43" height="29" rx="7" fill="#E0A157"/><path d="M47 71h20M84 67h25M68 93h27" stroke="#F6D39B" stroke-width="3" stroke-linecap="round" opacity=".75"/><circle cx="66" cy="82" r="2" fill="#9C5A24"/></g>`; break;
      case 'snackFriedEgg': bg = '#FFF4D9'; accent = '#F3BE55'; body = plate + `<path d="M38 96 q-10 -26 18 -30 q14 -22 36 -8 q28 -8 32 18 q8 24 -18 28 q-28 14 -50 2 q-22 2 -18 -10z" fill="#FFFEF6" stroke="#F3E2C8" stroke-width="2.5"/><circle cx="82" cy="82" r="18" fill="#FFC53D"/><circle cx="76" cy="76" r="5.5" fill="#FFE08A"/>`; break;
      case 'plum': bg = '#FFF0F0'; accent = '#D9959D'; body = cup('#B23A48', '#A82F40', plumIcon); break;
      case 'soymilk': bg = '#F6F2E8'; accent = '#D9C9A6'; body = cup('#F4E6C3', '#E36B3E', soyIcon); break;
      case 'mungbean': bg = '#F0F7EA'; accent = '#A8C68F'; body = cup('#A9C97F', '#5E9C47', mungIcon); break;
      case 'corn': bg = '#FFF7E1'; accent = '#EDC45B'; body = cup('#FFD45C', '#E8A72C', cornIcon); break;
      case 'jelly': bg = '#F9F0EA'; accent = '#C79A7D'; body = cup('#A6684B', '#8C5238', jellyIcon); break;
      case 'soybean': bg = '#F6F4EC'; accent = '#D5CCAE'; body = cup('#F7EDD0', '#7DAA59', beanIcon); break;
      case 'combo1': bg = '#FFF2E6'; accent = '#F2A66B'; body = combo('#F4E6C3', soyIcon); break;
      case 'combo2': bg = '#FFF3E0'; accent = '#EDAE56'; body = combo('#B23A48', plumIcon); break;
      case 'combo3': bg = '#FFF0EC'; accent = '#EE927B'; body = combo('#A9C97F', mungIcon); break;
      default: bg = '#FFF1E4'; accent = '#F6A377'; body = bowl('#F2643D', '#FFE3A6', '', true, false);
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect width="160" height="160" rx="34" fill="${bg}"/>${spark(accent)}${body}</svg>`;
  }

module.exports = { dishArtSvg: dishArt };
