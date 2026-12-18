import React from 'react'
import {
  AbsoluteFill,
  Audio,
  Composition,
  Img,
  registerRoot,
  staticFile,
  useCurrentFrame,
} from 'remotion'

import '../node_modules/@fontsource-variable/onest/index.css'
import '../node_modules/@fontsource-variable/unbounded/index.css'
import icon from '../public/icons/icon.svg'
import logo from '../public/icons/wordmark.svg'
import hatch from '../public/illustrations/body-types/hatchback.svg'
import fuel from '../public/illustrations/subjects/fuel.svg'
import mileage from '../public/illustrations/subjects/mileage.svg'
import power from '../public/illustrations/subjects/power.svg'
import price from '../public/illustrations/subjects/price.svg'

const blue = '#1f49ff',
  ink = '#101417',
  paper = '#f2f4ef',
  yellow = '#ffd43b',
  orange = '#ff5a2a',
  mint = '#bfead5'
const display = "'Unbounded Variable'",
  body = "'Onest Variable'"
const center = { display: 'flex', alignItems: 'center', justifyContent: 'center' }
const outline = { border: `5px solid ${ink}`, boxShadow: `10px 11px 0 ${ink}`, borderRadius: 32 }
const clamp = (x) => Math.min(1, Math.max(0, x))
const ease = (t, d = 0.42) => 1 - (1 - clamp(t / d)) ** 4
const pop = (t, d = 0.5) => {
  const x = clamp(t / d) - 1
  return 1 + 2.45 * x ** 3 + 1.45 * x ** 2
}
const enter = (t, dist = 120) => ({
  opacity: clamp(t * 8),
  transform: `translateY(${(1 - pop(t)) * dist}px)`,
})
const at = (left, top, width, height) => ({ position: 'absolute', left, top, width, height })
const text = (fontSize, color = ink) => ({
  fontFamily: display,
  fontSize,
  color,
  fontWeight: 720,
  letterSpacing: '-.015em',
  lineHeight: 1.16,
})
const tag = (background = yellow) => ({
  ...outline,
  background,
  padding: '13px 28px',
  borderRadius: 16,
  fontWeight: 850,
  width: 'fit-content',
  whiteSpace: 'nowrap',
})
const cars = [
  ['Hyundai i10', '3.599 €', '49 kW · 80.000 km'],
  ['Kia Picanto', '4.600 €', '51 kW · 100.000 km'],
  ['Chevrolet Aveo', '3.750 €', '62 kW · 40.000 km'],
  ['VW Polo', '3.150 €', '51 kW · 85.000 km'],
  ['Suzuki Swift', '3.700 €', '63 kW · 20.000 km'],
  ['Peugeot 107', '2.750 €', '50 kW · 95.000 km'],
]
const filters = ['Хечбек', 'Бензин', 'до 80 kW', 'до 105.000 km', 'до 5.000 €']
const pics = [hatch, fuel, power, mileage, price]
function Paper({ bg = paper, t = 0, dark = false }) {
  return (
    <AbsoluteFill
      style={{
        backgroundColor: bg,
        backgroundImage: `radial-gradient(${dark ? '#ffffff26' : '#10141722'} 1.6px, transparent 2px)`,
        backgroundSize: '32px 32px',
        backgroundPosition: `${t * 12}px ${t * 6}px`,
      }}
    />
  )
}
function Stamp({ t, children, bg = yellow, angle = -4, size = 48, style }) {
  return (
    <div
      style={{
        ...tag(bg),
        fontSize: size,
        transform: `rotate(${angle}deg) scale(${pop(t)})`,
        ...style,
      }}
    >
      {children}
    </div>
  )
}
function Car({ n, style }) {
  return <Img src={staticFile(`cars/${n + 1}.jpg`)} style={{ objectFit: 'cover', ...style }} />
}
function Row({ n, y, t = 1, fresh = false }) {
  return (
    <div
      style={{
        ...at(0, y, 990, 224),
        ...outline,
        ...enter(t, 250),
        background: fresh ? mint : 'white',
        display: 'flex',
        alignItems: 'center',
        gap: 34,
        padding: 14,
      }}
    >
      <Car n={n} style={{ height: 184, width: 280, borderRadius: 20 }} />
      <div>
        <div style={{ fontWeight: 800, fontSize: 46, letterSpacing: -1.8 }}>{cars[n][0]}</div>
        <div style={{ fontSize: 32, color: '#4e5e59', marginTop: 12 }}>
          {fresh ? 'Нов оглас' : cars[n][2]}
        </div>
      </div>
      <Stamp t={t} size={36} style={{ position: 'absolute', right: 32 }}>
        {cars[n][1]}
      </Stamp>
    </div>
  )
}
function Pointer({ x, y, click }) {
  return (
    <svg
      style={{
        ...at(x, y, 92, 112),
        transform: `scale(${1 - 0.3 * Math.sin(Math.PI * clamp(click / 0.22))})`,
        transformOrigin: 'top left',
      }}
      viewBox="0 0 80 100"
    >
      <path
        d="M6 6L73 58L44 59L62 90L44 97L27 66L6 85Z"
        fill="white"
        stroke={ink}
        strokeWidth="7"
        strokeLinejoin="round"
      />
    </svg>
  )
}
function Intro({ t }) {
  const beats = [0, 0.8, 1.6, 2.4, 2.8, 3.2, 3.4, 3.6, 3.8]
  const i = beats.findLastIndex((b) => b <= t),
    age = t - beats[i]
  const days = ['Понеделник', 'Вторник', 'Среда', 'Четврток', 'Петок', 'Сабота', 'Недела']
  return (
    <>
      <Paper t={t} />
      <div style={{ ...at(0, 0, 1920, 1080), transform: `scale(${1 + t * 0.009})` }}>
        <div style={{ ...at(0, 0, 788, 1080), background: blue, overflow: 'hidden' }}>
          <div
            style={{
              ...at(78, 130),
              fontWeight: 750,
              fontSize: 36,
              letterSpacing: 5,
              color: 'white',
            }}
          >
            БАРАМ КОЛА.
          </div>
          <div
            style={{
              ...at(75, 245, 645, 380),
              ...outline,
              background: 'white',
              transform: `rotate(${-3 + 6 * (1 - ease(age, 0.24))}deg)`,
            }}
          >
            <div
              style={{
                height: 86,
                background: yellow,
                borderRadius: '25px 25px 0 0',
                borderBottom: `5px solid ${ink}`,
              }}
            />
            {[65, 535].map((x) => (
              <div key={x} style={{ ...at(x, -38, 38, 90), background: ink, borderRadius: 30 }} />
            ))}
            <div
              style={{
                ...center,
                height: 285,
                ...text(65),
                transform: `translateY(${(1 - ease(age, 0.21)) * -40}px)`,
              }}
            >
              {days[i % 7]}
            </div>
          </div>
          <div
            style={{
              ...at(130, 732, 525, 142),
              ...center,
              ...outline,
              background: age < 0.1 ? yellow : 'white',
              fontSize: 54,
              fontWeight: 800,
              gap: 24,
              transform: `translateY(${age < 0.1 ? 9 : 0}px)`,
            }}
          >
            <svg
              width="62"
              height="62"
              viewBox="0 0 60 60"
              style={{ transform: `rotate(${ease(age, 0.36) * 360}deg)` }}
            >
              <path
                d="M52 27a22 22 0 1 0-5 18M52 7v20H32"
                fill="none"
                stroke={ink}
                strokeWidth="7"
                strokeLinecap="round"
              />
            </svg>
            Освежи
          </div>
          <Pointer x={524} y={823} click={age} />
        </div>
        <div style={{ ...at(850, 55), transform: `translateY(${(1 - ease(age, 0.3)) * -34}px)` }}>
          {[1, 2, 3, 4].map((n) => (
            <Row key={n} n={n} y={(n - 1) * 248} />
          ))}
        </div>
      </div>
      {t >= 4 && (
        <AbsoluteFill
          style={{
            ...center,
            background: yellow,
            clipPath: `circle(${ease(t - 4, 0.28) * 120}% at 27% 77%)`,
          }}
        >
          <div style={{ ...text(105), lineHeight: 1.42, textAlign: 'center', ...enter(t - 4.04) }}>
            А да ми пратеше{' '}
            <span style={{ color: blue, position: 'relative' }}>
              мејл
              <svg style={{ ...at(0, 128, '100%', 40) }} viewBox="0 0 355 45">
                <path
                  d="M4 30Q110 0 346 21"
                  fill="none"
                  stroke={blue}
                  strokeWidth="13"
                  pathLength="1"
                  strokeDasharray="1"
                  strokeDashoffset={1 - ease(t - 4.4)}
                />
              </svg>
            </span>
            <br />
            кога има нов оглас?
          </div>
        </AbsoluteFill>
      )}
    </>
  )
}
function Build({ t }) {
  const lines = [
    '> Идеја: извести ме за нов оглас',
    '+ пребарување',
    '+ зачувани огласи',
    '+ споредба',
    '+ АИ агент',
    '✓ reklama55',
  ]
  return (
    <>
      <Paper bg={blue} dark t={t} />
      <div style={{ ...at(120, 205), ...text(82, 'white'), ...enter(t) }}>
        Имав вишок
        <br />
        <span style={{ color: yellow }}>АИ токени.</span>
      </div>
      <div style={{ ...at(120, 553), ...text(77, 'white'), ...enter(t - 1.25) }}>
        И едно слободно
        <br />
        попладне.
      </div>
      <div
        style={{
          ...at(1030, 204, 789, 655),
          ...outline,
          background: ink,
          boxShadow: `16px 18px 0 ${yellow}`,
          transform: `translateX(${(1 - ease(t)) * 900}px) rotate(${4 - t}deg)`,
        }}
      >
        <div style={{ display: 'flex', gap: 15, padding: 36, borderBottom: '2px solid #474f53' }}>
          {[orange, yellow, mint].map((c) => (
            <div key={c} style={{ width: 25, height: 25, background: c, borderRadius: 30 }} />
          ))}
        </div>
        {lines.map((line, i) => (
          <div
            key={line}
            style={{
              margin: '30px 38px',
              color: i === 5 ? yellow : mint,
              fontFamily: 'monospace',
              fontSize: 34,
            }}
          >
            {line.slice(0, Math.floor(line.length * clamp((t - 0.25 - i * 0.42) / 0.4)))}
          </div>
        ))}
      </div>
      {t > 3.32 && (
        <AbsoluteFill
          style={{
            ...center,
            background: paper,
            transform: `translateY(${(1 - ease(t - 3.32, 0.32)) * 1100}px)`,
          }}
        >
          <Img src={logo} style={{ width: 1300, transform: `scale(${pop(t - 3.35, 0.6)})` }} />
          <div
            style={{
              ...at(0, 714, 1920),
              textAlign: 'center',
              fontSize: 49,
              fontWeight: 700,
              ...enter(t - 3.58),
            }}
          >
            Неофицијален клиент за Реклама5
          </div>
        </AbsoluteFill>
      )}
    </>
  )
}
function Search({ t }) {
  const prompt = 'Најди ми хечбек, бензин, до 80 kW,\nдо 105.000 km и до 5.000 €.'
  const typed = Math.floor(clamp((t - 0.18) / 2.72) * prompt.length)
  const zoom = clamp((t - 7.55) / 0.45) ** 3
  return (
    <>
      <Paper t={t} />
      <div
        style={{
          ...at(0, 0, 1920, 1080),
          transformOrigin: '960px 914px',
          transform: `scale(${1 + zoom * 17})`,
        }}
      >
        <div style={{ ...at(154, 110), ...center, gap: 32, ...text(60), ...enter(t) }}>
          <Img src={icon} width={99} />
          Кажи му на АИ што бараш.
        </div>
        <div
          style={{
            ...at(147, 270, 1626, 280),
            ...outline,
            background: 'white',
            padding: '44px 62px',
            fontSize: 68,
            lineHeight: 1.31,
            fontWeight: 680,
            letterSpacing: -2,
            ...enter(t),
          }}
        >
          {prompt.split(/(хечбек|бензин|до 80 kW|до 105.000 km|до 5.000 €)/).map((part, k, all) => {
            const n = (k - 1) / 2
            const active = k % 2 === 1 && t > 3.02 + n * 0.39
            const visible = typed - all.slice(0, k).join('').length
            return (
              <span
                key={all.slice(0, k + 1).join('')}
                style={{
                  whiteSpace: 'pre-wrap',
                  background: active
                    ? [yellow, mint, '#ffc9ae', '#b9d8ff', yellow][n]
                    : 'transparent',
                  borderRadius: 12,
                }}
              >
                {part.slice(0, Math.max(0, visible))}
              </span>
            )
          })}
          <span
            style={{ borderLeft: `6px solid ${blue}`, opacity: typed === prompt.length ? 0 : 1 }}
          />
        </div>
        {filters.map((f, i) => {
          const a = t - 3.02 - i * 0.39
          return (
            <div
              key={f}
              style={{
                ...at(146 + i * 330, 625, 303, 188),
                ...center,
                flexDirection: 'column',
                ...outline,
                background: [yellow, mint, '#ffc9ae', '#b9d8ff', yellow][i],
                ...enter(a, -250),
              }}
            >
              <Img src={pics[i]} style={{ height: 94, width: 144, objectFit: 'contain' }} />
              <div style={{ fontSize: 37, fontWeight: 800 }}>{f}</div>
            </div>
          )
        })}
        <div
          style={{
            ...at(721, 876, 478, 116),
            ...center,
            ...outline,
            background: t < 7.43 ? blue : ink,
            fontSize: 51,
            fontWeight: 780,
            color: 'white',
            ...enter(t - 5.18),
          }}
        >
          Пребарај →
        </div>
        <Pointer x={1114 + (1 - ease(t - 5.82, 1.5)) * 900} y={952} click={t - 7.4} />
      </div>
    </>
  )
}
function Pipeline({ t }) {
  const nodes = ['АИ агент', 'Филтри', 'Reklama5 API', 'Огласи']
  return (
    <>
      <Paper bg={ink} t={t} dark />
      <div style={{ ...at(110, 128), ...text(76, 'white'), ...enter(t) }}>
        Како работи <span style={{ color: yellow }}>под хауба?</span>
      </div>
      <div style={{ ...at(0, 485, 1920, 8), background: '#425153' }} />
      <div style={{ ...at(0, 485, 1920 * clamp(t / 3.6), 8), background: yellow }} />
      {Array.from({ length: 12 }, (_, i) => (
        <div
          key={i}
          style={{
            ...at(((t * 480 + i * 180) % 2160) - 100, 476, 48, 26),
            background: mint,
            borderRadius: 14,
          }}
        />
      ))}
      {nodes.map((n, i) => (
        <div
          key={n}
          style={{
            ...at(84 + i * 450, 362, 396, 253),
            ...center,
            flexDirection: 'column',
            gap: 18,
            ...outline,
            background: [yellow, paper, blue, mint][i],
            color: i === 2 ? 'white' : ink,
            fontWeight: 810,
            fontSize: 48,
            ...enter(t - i * 0.8, 220),
          }}
        >
          <div
            style={{
              ...text(63, i === 2 ? 'white' : ink),
              transform: `scale(${1 + 0.1 * Math.sin(t * 8 - i * 2)})`,
            }}
          >
            {['✦', '{ }', '↔', '≡'][i]}
          </div>
          {n}
        </div>
      ))}
      <div style={{ ...at(0, 740, 1920), textAlign: 'center' }}>
        {t < 3.45 ? (
          <div style={{ fontSize: 46, fontFamily: 'monospace', color: mint, ...enter(t - 0.55) }}>
            {'{ "fuel": "petrol", "maxKW": 80, "maxEUR": 5000 }'.slice(
              0,
              Math.floor(55 * clamp((t - 0.55) / 1.85)),
            )}
          </div>
        ) : (
          <div style={{ ...text(62, 'white'), ...enter(t - 3.45) }}>
            Истите огласи. <span style={{ color: yellow }}>Нов начин да ги најдеш.</span>
          </div>
        )}
      </div>
      {t > 5.65 && (
        <AbsoluteFill style={{ clipPath: `inset(0 ${100 * (1 - ease(t - 5.65, 0.75))}% 0 0)` }}>
          <Payoff t={t - 6.4} />
        </AbsoluteFill>
      )}
    </>
  )
}
function Payoff({ t }) {
  const night = ease(t - 2.22, 0.56) - ease(t - 4.4, 0.38)
  const mail = t - 4.8
  return (
    <>
      <Paper t={t} />
      <div
        style={{
          ...at(80, 62),
          transformOrigin: 'top left',
          transform: `scale(${1 - 0.17 * ease(mail)})`,
        }}
      >
        {(mail >= 0 ? [0, 1, 2, 3, 4] : [1, 2, 3, 4]).map((n) => (
          <Row
            key={n}
            n={n}
            t={n ? t + 0.74 - n * 0.08 : mail}
            fresh={!n}
            y={(n - 1 + pop(mail, 0.6)) * 247}
          />
        ))}
      </div>
      <div style={{ ...at(1140, 0, 780, 1080), background: blue }}>
        <div style={{ ...at(75, 217), ...text(57, 'white'), ...enter(t) }}>
          Зачувај го
          <br />
          пребарувањето.
        </div>
        {['Зачувај', 'Извести ме'].map((s, i) => {
          const on = t > 0.8 + i * 0.8
          return (
            <div
              key={s}
              style={{
                ...at(78, 465 + i * 170, 616, 128),
                ...outline,
                background: on ? yellow : 'white',
                ...center,
                gap: 24,
                fontWeight: 820,
                fontSize: 49,
                ...enter(t - 0.08),
              }}
            >
              <div
                style={{
                  width: 55,
                  height: 55,
                  border: `5px solid ${ink}`,
                  borderRadius: 14,
                  ...center,
                }}
              >
                {on ? '✓' : ''}
              </div>
              {s}
            </div>
          )
        })}
        <div style={{ ...at(78, 830), fontSize: 34, color: 'white', fontWeight: 650 }}>
          Со најава на Реклама5
        </div>
        <Pointer
          x={536 + (1 - ease(t - 0.12, 0.65)) * 320}
          y={550 + ease(t - 1, 0.56) * 170}
          click={t < 1 ? t - 0.8 : t - 1.6}
        />
      </div>
      {t >= 2.22 && <AbsoluteFill style={{ background: ink, opacity: night }} />}
      {t >= 2.22 && t < 4.8 && (
        <AbsoluteFill
          style={{
            ...center,
            flexDirection: 'column',
            gap: 52,
            background: t > 4.4 ? yellow : 'transparent',
            ...enter(t - 2.22),
          }}
        >
          <div style={{ ...text(54, t > 4.4 ? ink : yellow) }}>Следното утро</div>
          <div
            style={{ ...text(294, t > 4.4 ? ink : 'white'), fontVariantNumeric: 'tabular-nums' }}
          >
            {t > 4.4 ? '09:00' : '08:59'}
          </div>
        </AbsoluteFill>
      )}
      {mail >= 0 && (
        <>
          <div
            style={{
              ...at(958, 0, 962, 1080),
              background: blue,
              transform: `translateX(${(1 - ease(mail)) * 960}px)`,
            }}
          />
          <div
            style={{
              ...at(936, 222, 910, 398),
              ...outline,
              background: 'white',
              padding: 52,
              ...enter(mail, -520),
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 24,
                fontSize: 36,
                fontWeight: 730,
              }}
            >
              <Img src={icon} width={72} />
              reklama55 <span style={{ marginLeft: 'auto', color: '#56615d' }}>09:00</span>
            </div>
            <div style={{ height: 3, background: '#d7ded8', margin: '32px 0' }} />
            <div style={{ ...text(52) }}>Нов оглас за твоето пребарување</div>
          </div>
          <Stamp t={mail - 0.85} size={72} style={{ ...at(1160, 708) }}>
            Е така бе.
          </Stamp>
        </>
      )}
    </>
  )
}
function Burst({ t }) {
  const i = Math.floor(t / 1.6),
    a = t % 1.6
  return (
    <>
      <Paper bg={[mint, yellow, '#b9d8ff', ink][i]} dark={i === 3} t={t} />
      <div
        style={{
          ...at(0, 127, 1920),
          textAlign: 'center',
          ...text(77, i === 3 ? 'white' : ink),
          ...enter(a),
        }}
      >
        {['Спореди огласи.', 'Следи ја цената.', 'Од слика до предлог-оглас.', 'И за девовите.'][i]}
      </div>
      {i === 0 &&
        [0, 1].map((n) => (
          <div
            key={n}
            style={{
              ...at(220 + n * 770, 318, 706, 588),
              ...outline,
              background: 'white',
              padding: 22,
              transform: `translateX(${(1 - ease(a, 0.45)) * (n ? 960 : -960)}px) rotate(${n ? 3 : -3}deg)`,
            }}
          >
            <Car n={n} style={{ width: '100%', height: 410, borderRadius: 18 }} />
            <div
              style={{
                marginTop: 29,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 40,
                fontWeight: 800,
              }}
            >
              {cars[n][0]}
              <Stamp t={a - 0.24} size={36}>
                {cars[n][1]}
              </Stamp>
            </div>
          </div>
        ))}
      {i === 1 && (
        <>
          <Car
            n={5}
            style={{
              ...at(236, 312, 832, 590),
              ...outline,
              transform: `rotate(-4deg) scale(${pop(a)})`,
            }}
          />
          <div
            style={{
              ...at(979, 395),
              ...tag('white'),
              ...text(74),
              textDecoration: a > 0.4 ? 'line-through' : 'none',
              ...enter(a),
            }}
          >
            {cars[5][1]}
          </div>
          <Stamp t={a - 0.38} bg={mint} size={70} style={{ ...at(972, 591) }}>
            Падна цената!
          </Stamp>
        </>
      )}
      {i === 2 && (
        <>
          <Car
            n={3}
            style={{
              ...at(224, 328, 705, 495),
              ...outline,
              transform: `rotate(-5deg) scale(${pop(a, 0.33)})`,
            }}
          />
          <Stamp t={a - 0.13} size={39} style={{ ...at(354, 758) }}>
            HEIC → JPEG
          </Stamp>
          {['АИ предлог', 'Автомобили', cars[3][0], cars[3][1]].map((s, k) => (
            <div
              key={s}
              style={{
                ...at(1038, 317 + k * 144, 649, 115),
                ...outline,
                background: k ? 'white' : blue,
                color: k ? ink : 'white',
                fontSize: 50,
                fontWeight: 750,
                padding: '18px 36px',
                ...enter(a - 0.12 * k),
              }}
            >
              {s}
            </div>
          ))}
        </>
      )}
      {i === 3 &&
        ['MCP', 'WebMCP', 'Open Source'].map((v, k) => (
          <div key={v} style={{ ...at(0, 307 + 188 * k, 1920), ...center }}>
            <Stamp
              t={a - 0.18 * k}
              bg={[mint, yellow, '#b9d8ff'][k]}
              angle={k === 1 ? 4 : -4}
              size={87}
            >
              {v}
            </Stamp>
          </div>
        ))}
    </>
  )
}
function End({ t }) {
  return (
    <>
      <Paper t={t} />
      <div style={{ ...at(0, 0, 1920, 1080), ...center, flexDirection: 'column' }}>
        <Img
          src={logo}
          style={{
            width: 1230,
            transform: `scale(${1 + 1.6 * (1 - ease(t, 0.47))}) translateY(${(1 - ease(t, 0.65)) * 95}px)`,
          }}
        />
        <div style={{ ...text(57), marginTop: 59, ...enter(t - 0.34) }}>
          Истите огласи. Една петка плус.
        </div>
        <Stamp t={t - 0.64} bg={yellow} angle={-2} size={52} style={{ marginTop: 64 }}>
          Пробај го АИ агентот →
        </Stamp>
        <div style={{ ...text(53, blue), marginTop: 66, ...enter(t - 0.86) }}>
          reklama55.antonio.mk
        </div>
        <div style={{ fontSize: 40, fontWeight: 700, marginTop: 17, ...enter(t - 1.03) }}>
          github.com/antonio-ivanovski/reklama55
        </div>
      </div>
      <div
        style={{
          ...at(0, 978, 1920),
          textAlign: 'center',
          fontSize: 31,
          fontWeight: 600,
          ...enter(t - 1.13),
        }}
      >
        Независен, некомерцијален експеримент.
      </div>
    </>
  )
}
const scenes = [
  [0, Intro],
  [6.4, Build],
  [11.2, Search],
  [19.2, Pipeline],
  [25.6, Payoff],
  [33.6, Burst],
  [40, End],
]
function Film() {
  const frame = useCurrentFrame()
  const [start, Scene] = scenes.findLast(([s]) => frame >= Math.round(s * 60))
  return (
    <AbsoluteFill style={{ background: paper, fontFamily: body, color: ink, overflow: 'hidden' }}>
      <style>{'* { box-sizing:border-box }'}</style>
      <Audio src={staticFile('beat.wav')} />
      <Scene t={(frame - Math.round(start * 60)) / 60} />
    </AbsoluteFill>
  )
}
registerRoot(() => (
  <Composition
    id="Launch"
    component={Film}
    durationInFrames={2700}
    fps={60}
    width={1920}
    height={1080}
  />
))
