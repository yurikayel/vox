/**
 * @file Perfis memento: o acervo de domínio público (`data/frases-dominio-publico.js`) agrupado por autor, com o slug
 * da rota `#/memento/<slug>` e o ano de nascimento, que só o cabeçalho do perfil mostra (o cartão não leva datas).
 * Fica fora do boot: só a tela do perfil (`app/screens-memento.js`, por `import()`) o usa.
 * @module data/mementos
 */
import { FRASES, FOTOS_AUTORES, slugDoAutor } from "./frases-dominio-publico.js";

export { slugDoAutor };

/**
 * Ano de nascimento de cada autor do acervo (negativo antes da era comum). Os anos antigos são os da tradição
 * historiográfica e podem ser aproximados; texto oficial não tem.
 * @type {Readonly<Record<string, number>>}
 */
export const NASCIMENTOS = Object.freeze({
  "Aristóteles": -384, "Machado de Assis": 1839, "Galileu Galilei": 1564, "Castro Alves": 1847,
  "Sócrates, em Platão": -470, "Fiódor Dostoiévski": 1821, "Charles Darwin": 1809, "Rui Barbosa": 1849,
  "Frederick Douglass": 1818, "Jean-Jacques Rousseau": 1712, "Fernando Pessoa": 1888, "Isaac Newton": 1643,
  "Rabindranath Tagore": 1861, "Montesquieu": 1689, "Virginia Woolf": 1882, "Louis Pasteur": 1822,
  "Immanuel Kant": 1724, "Euclides da Cunha": 1866, "José Martí": 1853, "Cícero": -106,
  "Miguel de Cervantes": 1547, "Ada Lovelace": 1815, "Henry David Thoreau": 1817, "John Locke": 1632,
  "Liev Tolstói": 1828, "Francis Bacon": 1561, "Olympe de Gouges": 1748, "Victor Hugo": 1802, "Epicteto": 50,
  "Olavo Bilac": 1865, "John Stuart Mill": 1806, "Hipócrates": -460, "Simón Bolívar": 1783, "Émile Zola": 1840,
  "William Shakespeare": 1564, "Joaquim Nabuco": 1849, "Marco Aurélio": 121, "Oswald de Andrade": 1890,
  "Dante Alighieri": 1265, "Frédéric Bastiat": 1801, "Sófocles": -497, "Thomas Paine": 1737, "George Orwell": 1903,
  "Mário de Andrade": 1893, "Michel de Montaigne": 1533, "Abraham Lincoln": 1809, "Johann Wolfgang von Goethe": 1749,
  "Rosa Luxemburgo": 1871, "José Bonifácio de Andrada e Silva": 1763, "Sêneca": -4, "Étienne de La Boétie": 1530,
  "Charles Dickens": 1812, "Baruch Spinoza": 1632, "Confúcio": -551, "Mary Wollstonecraft": 1759,
  "Gonçalves Dias": 1823, "Platão": -428, "Tucídides": -460,
});

/**
 * Citações de um autor, na ordem do acervo.
 *
 * @param {string} slug Slug do autor.
 * @param {readonly import("./frases-dominio-publico.js").FraseDominioPublico[]} [acervo] Acervo (padrão: o do app).
 * @returns {import("./frases-dominio-publico.js").FraseDominioPublico[]} Lista vazia se o slug não existe.
 */
export function mementosDoAutor(slug, acervo = FRASES) {
  return acervo.filter((f) => slugDoAutor(f.autor) === slug);
}

/**
 * Dados do perfil memento: nome, nascimento (quando há), morte e o arquivo do retrato (quando há).
 *
 * @param {string} slug Slug do autor.
 * @param {readonly import("./frases-dominio-publico.js").FraseDominioPublico[]} [acervo] Acervo (padrão: o do app).
 * @returns {{autor: string, nascimento?: number, morte: number|null, foto?: string}|null} `null` se o slug não existe.
 */
export function autorDoSlug(slug, acervo = FRASES) {
  const f = acervo.find((x) => slugDoAutor(x.autor) === slug);
  if (!f) return null;
  const out = { autor: f.autor };
  if (Object.hasOwn(NASCIMENTOS, f.autor)) out.nascimento = NASCIMENTOS[f.autor];
  out.morte = f.morte;
  if (FOTOS_AUTORES[f.autor]) out.foto = FOTOS_AUTORES[f.autor];
  return out;
}
