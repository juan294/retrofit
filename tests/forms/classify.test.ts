import { describe, expect, it } from "vitest";
import { extractPage } from "@/lib/fetch/extract";
import { classifyForm } from "@/lib/forms/classify";

const url = "https://bakery.example/menu";
const formFrom = (html: string) => extractPage({ url, html, headers: {} }).forms[0]!;

describe("classifyForm", () => {
  it.each([
    ["Book a table", "party_size", "booking"],
    ["Reserva una mesa", "personas", "booking"],
    ["Place your order", "quantity", "order"],
    ["Haz tu pedido", "cantidad", "order"],
    ["Contact us", "message", "contact"],
    ["Contacto", "mensaje", "contact"],
    ["Join the newsletter", "interest", "signup"],
    ["Suscríbete al boletín", "interes", "signup"],
    ["Survey choices", "choice", "other"],
  ])("recognizes %s and separates its personal fields", (heading, field, kind) => {
    const form = formFrom(`<h2>${heading}</h2><form method="post">
      <input name="${field}"><input type="email" name="user_mail">
      <input name="nombre" aria-label="Tu nombre"><input name="street" autocomplete="shipping address-line1">
      <input name="phoneNumber"><input type="hidden" name="csrf" value="secret"></form>`);
    const result = classifyForm(form, new URL(url).origin);
    expect(result).toMatchObject({ eligible: true, kind });
    expect(result.agentFields.map((input) => input.name)).toEqual([field]);
    expect(result.personalFields.map((input) => input.name)).toEqual(["user_mail", "nombre", "street", "phoneNumber"]);
  });

  it.each([
    ['method="get"', '<input name="q">', /search or look-up/],
    ['method="post" action="https://another.example/submit"', '<input name="q">', /another site/],
    ['method="post" action="javascript:void(0)"', '<input name="q">', /invalid action/],
    ['method="post" enctype="text/plain"', '<input name="q">', /encoding/],
    ['method="post"', '<input name="secret" type="password">', /password/],
    ['method="post"', '<input name="upload" type="file">', /file/],
    ['method="post" onsubmit=""', '<input name="q">', /submit handler/],
    ['method="post"', '<input type="hidden" name="csrf">', /visible field/],
  ])("refuses unsupported forms with a reason (%s %s)", (attributes, field, reason) => {
    const result = classifyForm(formFrom(`<form ${attributes}>${field}</form>`), new URL(url).origin);
    expect(result).toMatchObject({ eligible: false, reason: expect.stringMatching(reason), agentFields: [], personalFields: [] });
  });

  it("supports personal-only forms and keeps party-size labels with the agent", () => {
    const newsletter = formFrom('<form method="post" aria-label="Newsletter"><input type="email" name="email"></form>');
    expect(classifyForm(newsletter, new URL(url).origin)).toMatchObject({ eligible: true, kind: "signup", agentFields: [], personalFields: [expect.objectContaining({ name: "email" })] });
    const party = formFrom('<form method="post"><input name="guest_count" aria-label="Number of guests"><input name="guestName"></form>');
    const classified = classifyForm(party, new URL(url).origin);
    expect(classified.agentFields.map(({ name }) => name)).toEqual(["guest_count"]);
    expect(classified.personalFields.map(({ name }) => name)).toEqual(["guestName"]);
  });
});

it("classifies a whole radio group as personal if any of its labels identify personal data", () => {
  const form = formFrom('<form method="post"><label>Other <input type="radio" name="choice" value="other"></label><label>Home address <input type="radio" name="choice" value="home"></label></form>');
  const result = classifyForm(form, new URL(url).origin);
  expect(result.agentFields).toEqual([]);
  expect(result.personalFields.map(({ name }) => name)).toEqual(["choice"]);
});

it("refuses actions rewritten by redaction and controls hidden by markup", () => {
  const scrubbed = formFrom('<form method="post" action="/contact?for=person@example.com"><input name="note"></form>');
  expect(classifyForm(scrubbed, new URL(url).origin)).toMatchObject({ eligible: false, reason: expect.stringMatching(/invalid action/) });
  const concealed = formFrom('<form method="post"><div hidden><input name="opaque"></div><input name="note"></form>');
  expect(classifyForm(concealed, new URL(url).origin)).toMatchObject({ eligible: false, reason: expect.stringMatching(/unsupported controls/) });
});

it("keeps accessible and placeholder indicators out of agent fields", () => {
  const form = formFrom('<p id="email-label">Email address</p><form method="post"><label>Contact detail <input name="f1" aria-labelledby="email-label"></label><input name="f2" placeholder="Your phone"><input name="f3" aria-label="Your name"><input name="note"></form>');
  const result = classifyForm(form, new URL(url).origin);
  expect(result.personalFields.map(({ name }) => name)).toEqual(["f1", "f2", "f3"]);
  expect(result.agentFields.map(({ name }) => name)).toEqual(["note"]);
});

it.each(["/checkout", "/login", "/account/confirm", "/api/%6Cogin", "/contact", "/api/newsletter"])("checks the write destination %s", (action) => {
  const form = formFrom(`<form method="post" action="${action}"><input name="note"></form>`);
  expect(classifyForm(form, new URL(url).origin).eligible).toBe(["/contact", "/api/newsletter"].includes(action));
});

it("refuses ambiguous method or encoding keywords and hidden fields that collide with visible names", () => {
  for (const html of [
    '<form method=" POST "><input name="note"></form>',
    '<form method="post" enctype=" multipart/form-data "><input name="note"></form>',
    '<form method="post"><input type=" hidden " name="token"><input name="note"></form>',
    '<form method="post"><input type="hidden" name="note"><input name="note"></form>',
  ]) {
    expect(classifyForm(formFrom(html), new URL(url).origin).eligible).toBe(false);
  }
});

it("refuses forms with read-only controls or secondary named submit buttons", () => {
  for (const html of [
    '<form method="post"><input name="note" readonly></form>',
    '<form method="post"><input name="note"><button>Send</button><button name="mode" value="alternate">Alternate</button></form>',
    '<form method="post"><input name="note"><button type="unknown" name="mode">Send</button></form>',
  ]) {
    expect(classifyForm(formFrom(html), new URL(url).origin)).toMatchObject({ eligible: false, reason: expect.stringMatching(/unsupported controls/) });
  }
});

it.each([
  ["English", ["Postal code", "ZIP", "City", "Town", "County", "Region", "State", "Province", "Country", "Date of birth"]],
  ["Spanish", ["Código postal", "Ciudad", "Pueblo", "Municipio", "Comarca", "Región", "Estado", "Provincia", "País", "Fecha de nacimiento"]],
  ["French", ["Code postal", "Ville", "Commune", "Département", "Région", "État", "Province", "Pays", "Date de naissance"]],
  ["German", ["Postleitzahl", "Stadt", "Ort", "Gemeinde", "Landkreis", "Region", "Bundesland", "Land", "Geburtsdatum"]],
  ["Portuguese", ["Código postal", "Cidade", "Município", "Concelho", "Distrito", "Região", "Estado", "Província", "País", "Data de nascimento"]],
  ["Italian", ["Codice postale", "Città", "Comune", "Paese", "Provincia", "Regione", "Stato", "Nazione", "Data di nascita"]],
])("keeps %s address parts and birth dates personal", (_language, labels) => {
  const personalNames = labels.map((_, i) => `detail_${i}`);
  const personal = labels.map((label, i) => `<label>${label}<input name="${personalNames[i]}"></label>`).join("");
  const form = formFrom(`<form method="post">${personal}<label>Booking date <input name="booking_date" type="date"></label></form>`);
  const result = classifyForm(form, new URL(url).origin);
  expect(result.personalFields.map(({ name }) => name)).toEqual(personalNames);
  expect(result.agentFields.map(({ name }) => name)).toEqual(["booking_date"]);
});

it("uses private address and birth-date names and autocomplete even without a label", () => {
  const result = classifyForm(formFrom(`<form method="post">
    <input name="postal_code"><input name="dob" type="date"><input name="birthDate" type="date">
    <input name="q1" autocomplete="shipping address-level2">
    <input name="q2" autocomplete="section-person bday"><input name="q3" autocomplete="bday-month">
    <input name="q4" autocomplete="bday-day"><input name="q5" autocomplete="bday-year">
    <input name="booking_date" type="date"></form>`), new URL(url).origin);
  expect(result.personalFields.map(({ name }) => name)).toEqual(["postal_code", "dob", "birthDate", "q1", "q2", "q3", "q4", "q5"]);
  expect(result.agentFields.map(({ name }) => name)).toEqual(["booking_date"]);
});

it.each([
  ['<input name="note"><input name="note">', "This form submits repeated field names."],
  ['<input name="__proto__">', "This form uses an unsupported field name."],
])("reports the specific reason when a form uses %s", (fields, reason) => {
  const result = classifyForm(formFrom(`<form method="post">${fields}</form>`), new URL(url).origin);
  expect(result).toMatchObject({ eligible: false, reason, agentFields: [], personalFields: [] });
});

it("asks to read again when the snapshot has no submit-handler finding", () => {
  const old = formFrom('<form method="post"><input name="note"></form>');
  delete old.hasInlineHandler;
  expect(classifyForm(old, new URL(url).origin)).toMatchObject({
    eligible: false, reason: "Read this site again to check how the form submits.", agentFields: [], personalFields: [],
  });
});
