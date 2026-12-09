import { isPrivatePath } from "@/lib/fetch/private-path";
import { taskWords } from "@/lib/score/task-words";
import type { FormExtract, FormInput } from "@/lib/snapshot/types";

const kinds = {
  booking: "book booking bookings reserve reservation reservations appointment schedule cita citas reservar reserva reservas reserver buchen buchung reservieren reservierung termin agendar prenota prenotare prenotazione",
  order: "order orders ordering checkout buy pedir pedido pedidos comprar commande commander bestellen bestellung einkaufen encomendar encomenda ordina ordinare ordine acquista",
  contact: "contact message feedback contacto contactar mensaje contacter kontakt kontaktieren nachricht contato contatar mensagem contatto contattaci messaggio",
  signup: "signup subscribe newsletter register subscription suscribete suscribir suscripcion boletin registro inscrire abonnement anmelden anmeldung abonnieren assinar inscricao iscrizione iscriviti iscriversi",
} as const;
const kindWords = Object.entries(kinds).map(([kind, words]) => [kind as keyof typeof kinds, words.split(" ")] as const);
export type FormKind = keyof typeof kinds | "other";

const personalWords = new Set([
  "name firstname lastname fullname surname forename email mail phone telephone mobile street address",
  "postal postcode zip zipcode city town county region state province country birth birthday birthdate dateofbirth dob bday",
  "nombre apellido apellidos correo telefono movil direccion domicilio ciudad pueblo municipio comarca estado provincia pais nacimiento",
  "nom prenom courriel adresse ville commune departement etat pays naissance",
  "vorname nachname telefon mobil strasse anschrift postleitzahl stadt ort gemeinde landkreis bundesland land geburtsdatum geburt",
  "nome sobrenome telefone celular endereco morada cep cidade concelho distrito regiao nascimento",
  "cognome telefono cellulare indirizzo postale citta comune paese regione stato nazione nascita",
].join(" ").split(" "));
const controlTypes = new Set(["submit", "reset", "button", "image"]);
const encodeTypes = new Set(["application/x-www-form-urlencoded", "multipart/form-data"]);

function words(text: string): string[] {
  return taskWords(text.replace(/([a-z])([A-Z])/g, "$1 $2"));
}

export function personalField(field: FormInput): boolean {
  return field.type === "email" || field.type === "tel" ||
    /(?:^|\s)(?:name|honorific-\S+|(?:given|additional|family)-name|email|tel\S*|(?:street-)?address\S*|postal-code|country(?:-name)?|bday(?:-day|-month|-year)?)(?:\s|$)/i.test(field.autocomplete ?? "") ||
    words([field.name, field.label, field.accessibleLabel, field.placeholder].join(" ")).some((word) => personalWords.has(word));
}

type NamedField = FormInput & { name: string };
export function classifyForm(form: FormExtract, siteOrigin: string): {
  eligible: boolean;
  kind: FormKind;
  reason?: string;
  agentFields: NamedField[];
  personalFields: NamedField[];
} {
  const action = new URL(form.action);
  const tokens = new Set(words([form.heading, form.submitLabel, action.pathname, ...form.inputs.map(({ name }) => name)].join(" ")));
  const kind: FormKind = kindWords.find(([, words]) => words.some((word) => tokens.has(word)))?.[0] ?? "other";
  const refuse = (reason: string) => ({ eligible: false, kind, reason, agentFields: [], personalFields: [] });
  if (form.method === "get") return refuse("This is a search or look-up form.");
  if (form.method !== "post") return refuse("This form does not use POST.");
  if (form.invalidAction) return refuse("This form has an invalid action.");
  if (action.origin !== siteOrigin) return refuse("This form submits to another site.");
  if (isPrivatePath(action.pathname)) return refuse("This form submits to an account, checkout or administration page.");
  if (form.enctype && !encodeTypes.has(form.enctype)) return refuse("This form uses an unsupported encoding.");
  if (form.inputs.some(({ type }) => type === "password" || type === "file")) return refuse("This form asks for a password or file.");
  if (form.hasInlineHandler) return refuse("This form uses an inline submit handler.");
  if (form.hasInlineHandler === undefined) return refuse("Read this site again to check how the form submits.");
  if (form.unsupportedControls) return refuse("This form uses unsupported controls.");

  const visible = form.inputs.filter((field): field is NamedField => !!field.name && !field.hidden && !field.disabled && !controlTypes.has(field.type));
  if (visible.length === 0) return refuse("This form has no visible field to submit.");
  const byName = new Map<string, NamedField>();
  const personalNames = new Set<string>();
  const hiddenNames = new Set(form.inputs.filter(({ hidden, disabled }) => hidden && !disabled).map(({ name }) => name));
  for (const field of visible) {
    if (["__proto__", "constructor", "prototype"].includes(field.name)) return refuse("This form uses an unsupported field name.");
    if (hiddenNames.has(field.name)) return refuse("This form shares a visible field name with a hidden field.");
    const first = byName.get(field.name);
    if (first && (field.type !== "radio" || first.type !== "radio")) return refuse("This form submits repeated field names.");
    if (!first) byName.set(field.name, field);
    if (personalField(field)) personalNames.add(field.name);
  }
  const fields = [...byName.values()];
  return { eligible: true, kind, agentFields: fields.filter(({ name }) => !personalNames.has(name)), personalFields: fields.filter(({ name }) => personalNames.has(name)) };
}
