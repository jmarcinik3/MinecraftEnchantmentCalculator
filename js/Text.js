// Loads the page's text from json/text/<language>.json: every string the page shows,
// and the item and enchantment names. Edit the wording there; this file only reads it.
//
// In the JSON:
// - Plain strings are used as they are.
// - `{name}` in a string is filled in by the page (e.g. "Replaces {name}"). Keep the
//   `{...}` parts and change the words around them. A list fills in as "A, B and C",
//   joined the way the language does it.
// - Text that depends on a number is an object: "plural" names the value it depends
//   on, then one string per plural form of the language ("one", "other", and for some
//   languages "few", "many"...), e.g.
//     { "plural": "count", "one": "{count} level", "other": "{count} levels" }
// - `help` entries are tooltips (shown on hover). `label` entries ending in `_label`
//   are read aloud by screen readers but not shown.
// - `names`: { items: {ns: name}, enchantments: {ns: name}, descriptions: {ns: text} }.
//
// Every language has the same entries as English (a test checks they match).

// Each language's name in its own language. Add a language here and as a JSON file.
// Keyed by the game's own locale codes (json/text/<code>.json, as the Minecraft Wiki lists them); `localeOf` turns one into the BCP 47 tag
// Intl and <html lang> take (en_us -> en-US, bar -> bar).
export const LANGUAGES = {
    af_za: "Afrikaans",
    ar_sa: "العربية",
    ast_es: "Asturianu",
    az_az: "Azərbaycanca",
    bar: "Boarisch",
    be_by: "Беларуская",
    bg_bg: "Български",
    bs_ba: "Bosanski",
    ca_es: "Català",
    cs_cz: "Čeština",
    cy_gb: "Cymraeg",
    da_dk: "Dansk",
    de_at: "Deutsch (Österreich)",
    de_ch: "Deutsch (Schweiz)",
    de_de: "Deutsch",
    el_gr: "Ελληνικά",
    en_au: "English (Australia)",
    en_ca: "English (Canada)",
    en_gb: "English (UK)",
    en_nz: "English (New Zealand)",
    en_pt: "Pirate Speak",
    en_ud: "ɥsᴉlɓuƎ",
    en_us: "English",
    enp: "Anglish",
    enws: "Shakespearean English",
    eo_uy: "Esperanto",
    es_ar: "Español (Argentina)",
    es_cl: "Español (Chile)",
    es_ec: "Español (Ecuador)",
    es_es: "Español",
    es_mx: "Español (México)",
    es_uy: "Español (Uruguay)",
    es_ve: "Español (Venezuela)",
    et_ee: "Eesti",
    eu_es: "Euskara",
    fa_ir: "فارسی",
    fi_fi: "Suomi",
    fil_ph: "Filipino",
    fr_ca: "Français (Canada)",
    fr_ch: "Français (Suisse)",
    fr_fr: "Français",
    fy_nl: "Frysk",
    ga_ie: "Gaeilge",
    gl_es: "Galego",
    he_il: "עברית",
    hi_in: "हिन्दी",
    hr_hr: "Hrvatski",
    hu_hu: "Magyar",
    hy_am: "Հայերեն",
    id_id: "Bahasa Indonesia",
    is_is: "Íslenska",
    it_it: "Italiano",
    ja_jp: "日本語",
    ka_ge: "ქართული",
    kk_kz: "Қазақша",
    ko_kr: "한국어",
    la_la: "Latina",
    lb_lu: "Lëtzebuergesch",
    lol_us: "LOLCAT",
    lt_lt: "Lietuvių",
    lv_lv: "Latviešu",
    mk_mk: "Македонски",
    mn_mn: "Монгол",
    ms_my: "Bahasa Melayu",
    mt_mt: "Malti",
    nl_be: "Nederlands (België)",
    nl_nl: "Nederlands",
    nn_no: "Norsk nynorsk",
    no_no: "Norsk bokmål",
    pl_pl: "Polski",
    pt_br: "Português (Brasil)",
    pt_pt: "Português (Portugal)",
    ro_ro: "Română",
    ru_ru: "Русский",
    sk_sk: "Slovenčina",
    sl_si: "Slovenščina",
    sq_al: "Shqip",
    sr_cs: "Srpski",
    sr_sp: "Српски",
    sv_se: "Svenska",
    th_th: "ไทย",
    tl_ph: "Tagalog",
    tr_tr: "Türkçe",
    uk_ua: "Українська",
    uz_uz: "Oʻzbekcha",
    val_es: "Valencià",
    vi_vn: "Tiếng Việt",
    zh_cn: "简体中文",
    zh_hk: "繁體中文（香港）",
    zh_tw: "繁體中文（台灣）",
};
// How sure each translation is, which the picker shows as the code's colour: 3 high (the game's own names and a well-known language), 2 moderate, 1 poor (needs a native speaker).
// The languages written right to left: the page sets <html dir="rtl"> for them (App.js applyLanguage).
export const RTL_LANGUAGES = new Set(["ar_sa", "fa_ir", "he_il"]);

export const CONFIDENCE = {
    af_za: 2, ar_sa: 2, ast_es: 2, az_az: 2, bar: 2, be_by: 2, bg_bg: 2, bs_ba: 2, ca_es: 3, cs_cz: 3, cy_gb: 2, da_dk: 3,
    de_at: 3, de_ch: 3, de_de: 3, el_gr: 3, en_au: 3, en_ca: 3, en_gb: 3, en_nz: 3, en_pt: 2, en_ud: 2, en_us: 3, enp: 2,
    enws: 2, eo_uy: 2, es_ar: 3, es_cl: 3, es_ec: 3, es_es: 3, es_mx: 3, es_uy: 3, es_ve: 3, et_ee: 2, eu_es: 2, fa_ir: 2,
    fi_fi: 3, fil_ph: 2, fr_ca: 3, fr_ch: 3, fr_fr: 3, fy_nl: 2, ga_ie: 2, gl_es: 2, he_il: 2, hi_in: 2, hr_hr: 2, hu_hu: 3,
    hy_am: 2, id_id: 3, is_is: 2, it_it: 3, ja_jp: 3, ka_ge: 2, kk_kz: 2, ko_kr: 3, la_la: 2, lb_lu: 2, lol_us: 2, lt_lt: 2,
    lv_lv: 2, mk_mk: 2, mn_mn: 2, ms_my: 2, mt_mt: 2, nl_be: 3, nl_nl: 3, nn_no: 2, no_no: 3, pl_pl: 3, pt_br: 3, pt_pt: 3,
    ro_ro: 3, ru_ru: 3, sk_sk: 2, sl_si: 2, sq_al: 2, sr_cs: 2, sr_sp: 2, sv_se: 3, th_th: 3, tl_ph: 2, tr_tr: 3, uk_ua: 3,
    uz_uz: 2, val_es: 2, vi_vn: 3, zh_cn: 3, zh_hk: 3, zh_tw: 3
};
// Codes Intl does not take (or has no rules for), and the locale used for their numbers, lists and plurals instead.
// English names (and a few aliases) for each language, so a search for "spanish" finds Español and "english" finds Pirate Speak: the picker's search reads these too.
export const SEARCH_NAMES = {
    af_za: "Afrikaans", ar_sa: "Arabic", ast_es: "Asturian",
    az_az: "Azerbaijani Azeri", bar: "Bavarian", be_by: "Belarusian",
    bg_bg: "Bulgarian", bs_ba: "Bosnian", ca_es: "Catalan",
    cs_cz: "Czech", cy_gb: "Welsh", da_dk: "Danish",
    de_at: "German Austrian", de_ch: "German Swiss", de_de: "German",
    el_gr: "Greek", en_au: "Australian", en_ca: "Canadian",
    en_gb: "British", en_nz: "New Zealand", en_pt: "Pirate Speak Pirate",
    en_ud: "Upside Down", en_us: "American", enp: "Anglish English",
    enws: "Shakespearean Early Modern English Shakespeare", eo_uy: "Esperanto", es_ar: "Argentina Argentinian Spanish",
    es_cl: "Chile Chilean Spanish", es_ec: "Ecuador Ecuadorian Spanish", es_es: "Spain Castilian Spanish",
    es_mx: "Mexico Mexican Spanish", es_uy: "Uruguay Uruguayan Spanish", es_ve: "Venezuela Venezuelan Spanish",
    et_ee: "Estonian", eu_es: "Basque", fa_ir: "Persian Farsi",
    fi_fi: "Finnish", fil_ph: "Filipino Philippines", fr_ca: "French Canadian Quebec",
    fr_ch: "French Swiss", fr_fr: "French", fy_nl: "West Frisian Frisian",
    ga_ie: "Irish Gaelic", gl_es: "Galician", he_il: "Hebrew",
    hi_in: "Hindi", hr_hr: "Croatian", hu_hu: "Hungarian",
    hy_am: "Armenian", id_id: "Indonesian", is_is: "Icelandic",
    it_it: "Italian", ja_jp: "Japanese", ka_ge: "Georgian",
    kk_kz: "Kazakh", ko_kr: "Korean", la_la: "Latin",
    lb_lu: "Luxembourgish", lol_us: "LOLCAT Lolspeak English", lt_lt: "Lithuanian",
    lv_lv: "Latvian", mk_mk: "Macedonian", mn_mn: "Mongolian",
    ms_my: "Malay", mt_mt: "Maltese", nl_be: "Dutch Belgian Flemish",
    nl_nl: "Dutch", nn_no: "Norwegian Nynorsk", no_no: "Norwegian Bokmal",
    pl_pl: "Polish", pt_br: "Portuguese Brazilian Brazil", pt_pt: "Portuguese Portugal European",
    ro_ro: "Romanian", ru_ru: "Russian", sk_sk: "Slovak",
    sl_si: "Slovenian", sq_al: "Albanian", sr_cs: "Serbian Latin",
    sr_sp: "Serbian Cyrillic", sv_se: "Swedish", th_th: "Thai",
    tl_ph: "Tagalog", tr_tr: "Turkish", uk_ua: "Ukrainian",
    uz_uz: "Uzbek", val_es: "Valencian", vi_vn: "Vietnamese",
    zh_cn: "Chinese Simplified Mandarin", zh_hk: "Chinese Traditional Hong Kong Cantonese", zh_tw: "Chinese Traditional Taiwan Mandarin"
};
const INTL_LOCALES = { enws: "en-GB" };
export const DEFAULT_LANGUAGE = "en_us";
export const localeOf = code => INTL_LOCALES[code] || code.split("_").map((part, i) => (i === 0 ? part : part.toUpperCase())).join("-");

const TEXT_FOLDER = "json/text/";
const TEXT_VERSION = ""; // deploy sets this to "?v=<commit>" (.github/stamp-version.sh)

const PLACEHOLDER = /\{([a-z_]+)\}/g;

// The text in use. Templates are functions taking an object of values, e.g.
// TEXT.wanted.replaces({ name: "Smite" }). Loading another language swaps the contents
// in place, so modules holding TEXT see the change.
export const TEXT = {};

// Turns a language's JSON into TEXT's shape: templates become functions.
export function compileText(data, language) {
    const plural_rules = new Intl.PluralRules(localeOf(language));
    const lists = new Intl.ListFormat(localeOf(language), { type: "conjunction" });
    const fill = (template, values = {}) => template.replace(PLACEHOLDER, (match, key) => {
        const value = values[key];
        if (value == null) return match;
        return Array.isArray(value) ? lists.format(value.map(String)) : String(value);
    });
    const build = (value, key) => {
        if (key === "names") return value;
        if (typeof value === "string") return value.search(PLACEHOLDER) >= 0 ? values => fill(value, values) : value;
        if (value && typeof value === "object" && "plural" in value) {
            return values => fill(value[plural_rules.select(Number(values[value.plural]))] ?? value.other, values);
        }
        if (value && typeof value === "object") {
            return Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, build(inner, name)]));
        }
        return value;
    };
    return build(data, "");
}

// Puts `data` (a language's JSON) in TEXT.
export function setText(data, language) {
    const compiled = compileText(data, language);
    for (const key of Object.keys(TEXT)) delete TEXT[key];
    Object.assign(TEXT, compiled);
}

// Loads a language (English if there is no such language) and returns its code.
export async function loadLanguage(language) {
    const chosen = LANGUAGES[language] ? language : DEFAULT_LANGUAGE;
    const response = await fetch(TEXT_FOLDER + chosen + ".json" + TEXT_VERSION);
    if (!response.ok) throw new Error("Couldn't load the " + chosen + " text: " + response.status);
    setText(await response.json(), chosen);
    return chosen;
}
