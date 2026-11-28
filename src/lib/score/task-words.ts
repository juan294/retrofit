// The lists use the same accent-free spelling as taskWords. Match whole words only.
const words = (values: string) => Object.freeze(values.split(" "));

export const TASK_WORDS = Object.freeze({
  en: words("contact book booking bookings order orders ordering reserve reservation reservations buy menu menus hire quote appointment schedule checkout shop"),
  es: words("contacto contactar cita citas reservar reserva reservas pedir pedido pedidos comprar compra tienda menu menus carta"),
  fr: words("contact contacter reserver reservation reservations commander commande commandes acheter achat boutique menu menus carte devis"),
  de: words("kontakt kontaktieren buchen buchung bestellen bestellung reservieren reservierung kaufen einkaufen speisekarte menu termin"),
  pt: words("contacto contato contactar contatar reservar reserva reservas agendar encomendar encomenda pedir pedido comprar compra loja menu cardapio ementa"),
  it: words("contatto contatti contatta contattaci prenota prenotare prenotazione prenotazioni ordina ordinare ordine acquista acquistare compra comprare menu preventivo"),
});

const SINGLE_WORDS = new Set(Object.values(TASK_WORDS).flat());

export function taskWords(text: string): string[] {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/\p{L}+/gu) ?? [];
}

export function hasTaskWords(text: string): boolean {
  const tokens = taskWords(text);
  return tokens.some((word, i) =>
    SINGLE_WORDS.has(word) || (word === "get" && tokens[i + 1] === "in" && tokens[i + 2] === "touch"),
  );
}
