"""Build the standalone case-study pages.

Reads content/cases/<slug>.json and writes cases/<slug>.html.
Run from the repository root:  python3 tools/build_cases.py

Each JSON file holds:
  name, name_en        - case title
  meta, meta_en        - one line: niche, place, years
  lead, lead_en        - one-paragraph summary shown at the top
  cover                - image path relative to the site root
  numbers              - [[value, label_ru, label_en], ...] key results
  source               - [label, url] where the original was published
  blocks               - the case body: {"t": "h2"|"h3"|"p"|"ul"|"ol"|"img"|"quote", ...}
"""
import html
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "content" / "cases"
OUT = ROOT / "cases"

TG = "https://t.me/ais_zar"
PORTFOLIO = "https://darling-baklava-a12206.netlify.app"
HUMAN = ('<p class="case__human case__human--page"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-5L15.5 4.5a2.1 2.1 0 013 3L8 18z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M13.5 6.5l3 3" stroke="currentColor" stroke-width="2"/></svg>'
         '<span data-en="Made by a human before AI">Сделано человеком до ИИ</span></p>')


def esc(s):
    return html.escape(s or "", quote=True)


def en(attr_text):
    """data-en attribute (HTML allowed inside, so escape for an attribute)."""
    return f' data-en="{esc(attr_text)}"' if attr_text else ""


def rel(path):
    return "../" + path if path and not path.startswith(("http", "../")) else path


def links_external(h):
    return h.replace("<a href=", '<a target="_blank" rel="noopener" href=')


def plural_shots(n):
    if n % 10 == 1 and n % 100 != 11:
        ru = "скриншот"
    elif 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        ru = "скриншота"
    else:
        ru = "скриншотов"
    return f"{n} {ru}", f"{n} screenshot{'s' if n != 1 else ''}"


def shotref(caps, n, url, video=False):
    text = "".join(f"<p>{links_external(c)}</p>" for c in caps)
    # all case materials live in the content portfolio, filtered by brand
    link = (f'<a class="shotref__link" href="{PORTFOLIO}" target="_blank" rel="noopener" '
            f'data-en="See the materials in the portfolio">Материалы — в портфолио</a>')
    kind = " shotref--video" if video else ""
    return (f'<figure class="shotref{kind}"><span class="shotref__ic" aria-hidden="true"></span>'
            f'<figcaption>{text}{link}</figcaption></figure>')


def render_blocks(blocks, src_url=None):
    out, gallery = [], []

    def flush():
        if not gallery:
            return
        tall = all(b.get("h", 1) > b.get("w", 1) * 1.15 for b in gallery)
        cls = "gallery gallery--tall" if tall else "gallery"
        if len(gallery) == 1:
            cls += " gallery--one"
        figs = "".join(
            f'<button type="button" class="shot" aria-label="Открыть изображение" data-en-aria-label="Open image">'
            f'<img src="{esc(rel(b["src"]))}" width="{b.get("w", "")}" height="{b.get("h", "")}" loading="lazy" alt=""></button>'
            for b in gallery
        )
        out.append(f'<div class="{cls}">{figs}</div>')
        gallery.clear()

    for b in blocks:
        t = b["t"]
        if t == "img" and b.get("cap"):
            flush()
            out.append(
                f'<figure class="stat"><button type="button" class="shot" aria-label="Открыть изображение" data-en-aria-label="Open image">'
                f'<img src="{esc(rel(b["src"]))}" width="{b.get("w", "")}" height="{b.get("h", "")}" loading="lazy" alt="{esc(b["cap"])}"></button>'
                f'<figcaption{en(b.get("cap_en"))}>{esc(b["cap"])}</figcaption></figure>')
            continue
        if t == "img":
            gallery.append(b)
            continue
        if t == "shots" and all(not x.startswith("http") for x in b["srcs"]):
            # screenshots copied into the site, shown in place with their captions
            flush()
            sizes = b.get("sizes") or [[0, 0]] * len(b["srcs"])
            caps = b.get("caps", [])
            caps_en = b.get("caps_en", [])
            per = len(caps) == len(b["srcs"]) and len(caps) > 1
            tall = all(h > w * 1.15 for w, h in sizes)
            cls = "gallery gallery--tall" if tall else "gallery"
            if len(b["srcs"]) == 1:
                cls += " gallery--one"
            figs = ""
            for i, x in enumerate(b["srcs"]):
                cap = ""
                if per:
                    cap = f'<figcaption{en(caps_en[i] if i < len(caps_en) else "")}>{links_external(caps[i])}</figcaption>'
                figs += (f'<figure><button type="button" class="shot" aria-label="Открыть изображение" data-en-aria-label="Open image">'
                         f'<img src="{esc(rel(x))}" width="{sizes[i][0]}" height="{sizes[i][1]}" loading="lazy" alt=""></button>{cap}</figure>')
            out.append(f'<div class="{cls}">{figs}</div>')
            if caps and not per:
                for i, c in enumerate(caps):
                    out.append(f'<p class="gallery__cap"{en(caps_en[i] if i < len(caps_en) else "")}>{links_external(c)}</p>')
            continue
        flush()
        if t == "shots":
            out.append(shotref(b.get("caps", []), len(b["srcs"]), src_url))
            continue
        if t == "video":
            out.append(shotref([b["cap"]] if b.get("cap") else [], 1, b["url"], video=True))
            continue
        e = en(links_external(b["html_en"])) if b.get("html_en") else ""
        if t in ("h2", "h3"):
            out.append(f"<{t}{e}>{links_external(b['html'])}</{t}>")
        elif t == "p":
            out.append(f"<p{e}>{links_external(b['html'])}</p>")
        elif t == "quote":
            out.append(f"<blockquote><p{e}>{links_external(b['html'])}</p></blockquote>")
        elif t in ("ul", "ol"):
            start = f' start="{b["start"]}"' if t == "ol" and b.get("start", 1) != 1 else ""
            ie = b.get("items_en", [])
            items = "".join(f"<li{en(links_external(ie[j])) if j < len(ie) else ''}>{links_external(i)}</li>" for j, i in enumerate(b["items"]))
            out.append(f"<{t}{start}>{items}</{t}>")
    flush()
    return "\n".join(out)


def page(slug, c, others):
    numbers = "".join(
        f'<li><b{en(n[3]) if len(n) > 3 else ""}>{esc(n[0])}</b><span{en(n[2])}>{esc(n[1])}</span></li>' for n in c["numbers"]
    )
    brand = c.get("filter", c["name"])
    src_url = PORTFOLIO
    shots_btn = (
        f'<a class="btn btn--ghost" href="{PORTFOLIO}" target="_blank" rel="noopener" '
        f'data-en="Materials in the portfolio">Материалы в портфолио</a>'
    )
    source = (
        f'<aside class="shots-note"><div><b data-en="Materials and links for this case">Материалы и ссылки по кейсу</b>'
        f'<p data-en="Visuals, videos and account links are collected in my content portfolio. Open it and pick “{esc(c.get("filter_en", brand))}” in the filter.">'
        f'Визуалы, видео и ссылки на аккаунты собраны в моём портфолио с контентом. Откройте его и выберите «{esc(brand)}» в фильтре.</p></div>'
        f'{shots_btn}</aside>'
    )
    more = "".join(
        f'<li><a href="{esc(o)}.html"><img src="{esc(rel(oc["cover"]))}" alt="" loading="lazy">'
        f'<b{en(oc.get("name_en"))}>{esc(oc["name"])}</b><span{en(oc.get("meta_en"))}>{esc(oc["meta"])}</span></a></li>'
        for o, oc in others
    )
    title_en = c.get("name_en") or c["name"]
    return f"""<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(c["name"])} — кейс Айсылу Зариповой</title>
<meta name="description" content="{esc(c["lead"])}">
<meta property="og:title" content="{esc(c["name"])} — кейс Айсылу Зариповой">
<meta property="og:description" content="{esc(c["lead"])}">
<meta property="og:image" content="{esc(rel(c["cover"]))}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Golos+Text:wght@400;500;600&family=Playfair+Display:ital,wght@0,500;0,600;1,500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="../styles.css">
</head>
<body class="cpage-body" data-title-en="{esc(title_en)} — case study by Aisylu Zaripova" data-desc-en="{esc(c.get("lead_en", ""))}">
<a class="skip" href="#main" data-en="Skip to content">К содержанию</a>
<div class="progress" aria-hidden="true"></div>
<header class="top">
  <div class="wrap top__in">
    <a class="brand" href="../" data-en="Aisylu Zaripova">Айсылу Зарипова</a>
    <nav class="nav" aria-label="Навигация">
      <a href="../#cases" data-en="All cases">Все кейсы</a>
      <a href="../#services" data-en="Services">Услуги</a>
      <a href="../#reviews" data-en="Reviews">Отзывы</a>
    </nav>
    <div class="top__act">
      <div class="lang" role="group" aria-label="Язык / Language">
        <button type="button" data-lang="ru" aria-pressed="true">RU</button>
        <button type="button" data-lang="en" aria-pressed="false">EN</button>
      </div>
      <a class="btn btn--sm" href="{TG}" target="_blank" rel="noopener" data-en="Message me">Написать</a>
    </div>
  </div>
</header>

<main id="main">
  <section class="chero">
    <div class="wrap chero__in">
      <div class="chero__text">
        <a class="back" href="../#cases" data-en="Back to all cases">Ко всем кейсам</a>
        {HUMAN if c.get("human") else ""}
        <p class="chero__meta"{en(c.get("meta_en"))}>{esc(c["meta"])}</p>
        <h1{en(c.get("name_en"))}>{esc(c["name"])}</h1>
        <p class="chero__lead"{en(c.get("lead_en"))}>{esc(c["lead"])}</p>
        <div class="chero__cta">
          <a class="btn" href="{TG}" target="_blank" rel="noopener" data-en="Discuss a project">Обсудить проект</a>
          {shots_btn}
        </div>
      </div>
      <div class="chero__pic">
        <div class="chero__sun" aria-hidden="true"></div>
        <img src="{esc(rel(c["cover"]))}" alt="" class="{'is-logo' if c.get('cover_logo') else ''}">
      </div>
    </div>
    <div class="wrap">
      <ul class="cnums">{numbers}</ul>
    </div>
  </section>

  <article class="wrap prose">
    {render_blocks(c["blocks"], src_url)}
    {source}
  </article>

  <section class="contact">
    <div class="wrap">
      <div class="contact__box">
        <div>
          <h2 data-en="Want results like these?">Хотите такие же результаты?</h2>
          <p data-en="Tell me about your project and I’ll suggest where to start.">Расскажите о своём проекте, и я предложу, с чего начать.</p>
        </div>
        <ul class="contact__list">
          <li><span>Telegram</span><a href="{TG}" target="_blank" rel="noopener">@ais_zar</a></li>
          <li><span>Email</span><a href="mailto:aiszar.smm@gmail.com">aiszar.smm@gmail.com</a></li>
          <li><span data-en="WhatsApp / Calls">WhatsApp / Звонки</span><a href="https://wa.me/79872375510" target="_blank" rel="noopener">+7 (987) 237-55-10</a></li>
        </ul>
      </div>
    </div>
  </section>

  <section class="wrap more">
    <h2 data-en="More cases">Другие кейсы</h2>
    <ul class="more__list">{more}</ul>
    <a class="btn btn--ghost" href="../#cases" data-en="All cases">Все кейсы</a>
  </section>
</main>

<dialog class="lightbox" aria-label="Изображение" data-en-aria-label="Image">
  <img src="" alt="">
  <button type="button" class="lightbox__close" aria-label="Закрыть" data-en-aria-label="Close">×</button>
</dialog>

<footer class="foot">
  <div class="wrap foot__in">
    <span data-en="Aisylu Zaripova, international marketer and SMM specialist">Айсылу Зарипова, международный маркетолог и SMM-специалист</span>
    <a href="#main" data-en="Back to top">Наверх</a>
  </div>
</footer>
<script src="../script.js"></script>
</body>
</html>
"""


def main():
    OUT.mkdir(exist_ok=True)
    cases = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted(SRC.glob("*.json"))}
    order = sorted(cases, key=lambda s: cases[s].get("order", 99))
    for i, slug in enumerate(order):
        others = [(o, cases[o]) for o in order[i + 1:] + order[:i]][:3]
        (OUT / f"{slug}.html").write_text(page(slug, cases[slug], others), encoding="utf-8")
        print("built", f"cases/{slug}.html")


if __name__ == "__main__":
    main()
