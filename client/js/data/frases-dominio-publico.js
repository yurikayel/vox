/**
 * @file Acervo da "Frase do dia": citações de domínio público, curadas à mão, para a Praça (feed) da Vox.
 *
 * Critérios de entrada (conferidos por `tests/frase-do-dia.test.js`):
 * - autor morto há mais de 70 anos (Lei 9.610/1998, art. 41: o prazo conta de 1º de janeiro do ano seguinte à morte;
 *   o acervo só aceita morte até 1955), ou texto oficial sem proteção (Lei 9.610, art. 8º, IV), marcado `oficial: true`
 *   e com `morte: null`;
 * - texto em português: original em português, ou tradução própria curta (`traducao: true`) feita do original, nunca
 *   cópia de tradução de terceiros;
 * - fonte verificável (`obra` e `ano`); `aprox: true` quando o ano é aproximado; ano antes da era comum é negativo;
 * - ficam de fora as frases famosas de atribuição duvidosa ou apócrifa (por exemplo "Discordo do que dizes, mas
 *   defenderei até a morte o teu direito de dizê-lo", que é de 1906 e não de Voltaire; "Para o triunfo do mal basta
 *   que os bons não façam nada", sem fonte em Burke; "E pur si muove", atribuída a Galileu sem documento; "Somos o
 *   que repetidamente fazemos", que é de Will Durant e não de Aristóteles). Na dúvida, não entra;
 * - sem propaganda partidária: o acervo mistura pensamento político de várias tradições, literatura, direitos,
 *   ciência e resistência cultural.
 *
 * A ordem do array já alterna os temas; `render/frase-do-dia.js` escolhe a do dia por data local.
 * @module data/frases-dominio-publico
 */

/**
 * @typedef {object} FraseDominioPublico
 * @property {string} id Identificador estável (`autor-assunto`).
 * @property {string} texto Citação em português.
 * @property {string} autor Autor (ou "Texto oficial").
 * @property {string} obra Obra e, quando houver, capítulo, artigo ou página.
 * @property {number} ano Ano da obra (negativo antes da era comum).
 * @property {boolean} [aprox] O ano é aproximado.
 * @property {number|null} morte Ano da morte do autor; `null` só em texto oficial.
 * @property {boolean} [oficial] Texto oficial sem proteção autoral.
 * @property {boolean} [traducao] Tradução própria do original.
 * @property {"politica"|"literatura"|"direitos"|"ciencia"|"resistencia"} tema Tema, para equilibrar o acervo.
 */

/** Ano da morte mais recente aceito (70 anos, Lei 9.610, art. 41, em 2026). */
export const MORTE_MAXIMA_ACEITA = 1955;

/**
 * Retrato de cada autor que tem foto livre: nome do autor (como em `autor`) → nome do arquivo em
 * `client/images/autores/<nome>.webp` (200×250, preto e branco, WebP). Só entra retrato de domínio público ou CC0
 * com licença conferida; autor, licença e origem de cada um estão em `docs/legal/atribuicoes-fotos-autores.md`.
 * Quem não está aqui (os textos oficiais, os antigos de busto idealizado e os sem foto livre) aparece com monograma.
 * Os arquivos ficam fora do `SHELL_ASSETS`: a Praça funciona offline com o monograma no lugar da foto.
 * @type {Readonly<Record<string, string>>}
 */
export const FOTOS_AUTORES = Object.freeze({
  "Machado de Assis": "machado-de-assis",
  "Castro Alves": "castro-alves",
  "Fiódor Dostoiévski": "dostoievski",
  "Charles Darwin": "darwin",
  "Rui Barbosa": "rui-barbosa",
  "Frederick Douglass": "douglass",
  "Jean-Jacques Rousseau": "rousseau",
  "Fernando Pessoa": "pessoa",
  "Isaac Newton": "newton",
  "Rabindranath Tagore": "tagore",
  "Montesquieu": "montesquieu",
  "Virginia Woolf": "woolf",
  "Louis Pasteur": "pasteur",
  "Immanuel Kant": "kant",
  "Euclides da Cunha": "euclides-da-cunha",
  "José Martí": "marti",
  "Ada Lovelace": "lovelace",
  "Henry David Thoreau": "thoreau",
  "John Locke": "locke",
  "Liev Tolstói": "tolstoi",
  "Francis Bacon": "bacon",
  "Olympe de Gouges": "gouges",
  "Victor Hugo": "hugo",
  "Olavo Bilac": "bilac",
  "John Stuart Mill": "mill",
  "Simón Bolívar": "bolivar",
  "Émile Zola": "zola",
  "Joaquim Nabuco": "nabuco",
  "Frédéric Bastiat": "bastiat",
  "Thomas Paine": "paine",
  "Michel de Montaigne": "montaigne",
  "Abraham Lincoln": "lincoln",
  "Johann Wolfgang von Goethe": "goethe",
  "Rosa Luxemburgo": "luxemburgo",
  "José Bonifácio de Andrada e Silva": "jose-bonifacio",
  "Charles Dickens": "dickens",
  "Baruch Spinoza": "spinoza",
  "Mary Wollstonecraft": "wollstonecraft",
  "Gonçalves Dias": "goncalves-dias",
  "Galileu Galilei": "galileu"
});

/** @type {readonly FraseDominioPublico[]} */
export const FRASES = Object.freeze([
  { id: "constituicao-poder-do-povo", texto: "Todo o poder emana do povo, que o exerce por meio de representantes eleitos ou diretamente, nos termos desta Constituição.", autor: "Texto oficial", obra: "Constituição da República Federativa do Brasil, art. 1º, parágrafo único", ano: 1988, morte: null, oficial: true, tema: "direitos" },
  { id: "aristoteles-animal-politico", texto: "O ser humano é, por natureza, um animal político.", autor: "Aristóteles", obra: "Política, livro I, 1253a", ano: -330, aprox: true, morte: -322, traducao: true, tema: "politica" },
  { id: "machado-marcela", texto: "Marcela amou-me durante quinze meses e onze contos de réis; nada menos.", autor: "Machado de Assis", obra: "Memórias Póstumas de Brás Cubas, cap. XVII", ano: 1881, morte: 1908, tema: "literatura" },
  { id: "galileu-livro-da-natureza", texto: "A filosofia está escrita neste grandíssimo livro que continuamente se abre diante de nossos olhos, o universo; mas não se pode entendê-lo sem antes aprender a língua em que está escrito: a língua da matemática.", autor: "Galileu Galilei", obra: "O Ensaiador (Il Saggiatore), § 6", ano: 1623, morte: 1642, traducao: true, tema: "ciencia" },
  { id: "castroalves-navio-negreiro", texto: "Existe um povo que a bandeira empresta / P'ra cobrir tanta infâmia e cobardia!", autor: "Castro Alves", obra: "Os Escravos, \"O Navio Negreiro\", canto VI (publicação póstuma em livro)", ano: 1883, morte: 1871, tema: "resistencia" },
  { id: "dudh-art1", texto: "Todos os seres humanos nascem livres e iguais em dignidade e direitos. São dotados de razão e consciência e devem agir em relação uns aos outros com espírito de fraternidade.", autor: "Texto oficial", obra: "Declaração Universal dos Direitos Humanos, art. 1º", ano: 1948, morte: null, oficial: true, tema: "direitos" },
  { id: "socrates-vida-examinada", texto: "Uma vida sem exame não vale a pena ser vivida.", autor: "Sócrates, em Platão", obra: "Apologia de Sócrates, 38a", ano: -399, aprox: true, morte: -399, traducao: true, tema: "politica" },
  { id: "dostoievski-todos-responsaveis", texto: "Cada um de nós é culpado diante de todos, por todos e por tudo.", autor: "Fiódor Dostoiévski", obra: "Os Irmãos Karamázov", ano: 1880, morte: 1881, traducao: true, tema: "literatura" },
  { id: "darwin-grandeza-da-vida", texto: "Há grandeza nesta visão da vida.", autor: "Charles Darwin", obra: "A Origem das Espécies, trecho da última frase", ano: 1859, morte: 1882, traducao: true, tema: "ciencia" },
  { id: "rui-justica-atrasada", texto: "Justiça atrasada não é justiça, senão injustiça qualificada e manifesta.", autor: "Rui Barbosa", obra: "Oração aos Moços", ano: 1921, morte: 1923, tema: "direitos" },
  { id: "douglass-poder-e-exigencia", texto: "O poder não concede nada sem uma exigência. Nunca concedeu e nunca concederá.", autor: "Frederick Douglass", obra: "Discurso em Canandaigua (Nova York), 3 de agosto de 1857", ano: 1857, morte: 1895, traducao: true, tema: "resistencia" },
  { id: "rousseau-nasceu-livre", texto: "O ser humano nasceu livre, e por toda parte está a ferros.", autor: "Jean-Jacques Rousseau", obra: "Do Contrato Social, livro I, cap. 1", ano: 1762, morte: 1778, traducao: true, tema: "politica" },
  { id: "pessoa-tudo-vale-a-pena", texto: "Tudo vale a pena / Se a alma não é pequena.", autor: "Fernando Pessoa", obra: "Mensagem, \"Mar Português\"", ano: 1934, morte: 1935, tema: "literatura" },
  { id: "newton-ombros-de-gigantes", texto: "Se vi mais longe, foi por estar sobre ombros de gigantes.", autor: "Isaac Newton", obra: "Carta a Robert Hooke, 5 de fevereiro de 1675/6, estilo antigo (15 de fevereiro de 1676 no calendário gregoriano)", ano: 1676, morte: 1727, traducao: true, tema: "ciencia" },
  { id: "cf-art5-igualdade", texto: "Homens e mulheres são iguais em direitos e obrigações, nos termos desta Constituição.", autor: "Texto oficial", obra: "Constituição da República Federativa do Brasil, art. 5º, I", ano: 1988, morte: null, oficial: true, tema: "direitos" },
  { id: "tagore-mente-sem-medo", texto: "Onde a mente está sem medo e a cabeça é mantida erguida; onde o saber é livre.", autor: "Rabindranath Tagore", obra: "Gitanjali, poema 35", ano: 1912, morte: 1941, traducao: true, tema: "resistencia" },
  { id: "montesquieu-poder-freia-poder", texto: "Para que não se possa abusar do poder, é preciso que, pela disposição das coisas, o poder freie o poder.", autor: "Montesquieu", obra: "Do Espírito das Leis, livro XI, cap. 4", ano: 1748, morte: 1755, traducao: true, tema: "politica" },
  { id: "woolf-quarto-proprio", texto: "Uma mulher precisa de dinheiro e de um quarto próprio se quiser escrever ficção.", autor: "Virginia Woolf", obra: "Um Teto Todo Seu (A Room of One's Own)", ano: 1929, morte: 1941, traducao: true, tema: "literatura" },
  { id: "lei-aurea", texto: "É declarada extinta desde a data desta lei a escravidão no Brasil.", autor: "Texto oficial", obra: "Lei nº 3.353, de 13 de maio de 1888 (Lei Áurea), art. 1º (grafia atualizada)", ano: 1888, morte: null, oficial: true, tema: "direitos" },
  { id: "pasteur-espirito-preparado", texto: "Nos campos da observação, o acaso só favorece os espíritos preparados.", autor: "Louis Pasteur", obra: "Discurso de abertura da Faculdade de Ciências de Lille, 7 de dezembro de 1854", ano: 1854, morte: 1895, traducao: true, tema: "ciencia" },
  { id: "kant-ousa-saber", texto: "Ousa saber! Tem a coragem de te servires do teu próprio entendimento.", autor: "Immanuel Kant", obra: "Resposta à pergunta: o que é o Esclarecimento?", ano: 1784, morte: 1804, traducao: true, tema: "politica" },
  { id: "euclides-sertanejo", texto: "O sertanejo é, antes de tudo, um forte.", autor: "Euclides da Cunha", obra: "Os Sertões, parte II, cap. 3", ano: 1902, morte: 1909, tema: "literatura" },
  { id: "dddh-art1", texto: "Os homens nascem e permanecem livres e iguais em direitos.", autor: "Texto oficial", obra: "Declaração dos Direitos do Homem e do Cidadão (França), art. 1º", ano: 1789, morte: null, oficial: true, traducao: true, tema: "direitos" },
  { id: "marti-ser-culto", texto: "Ser culto é o único modo de ser livre.", autor: "José Martí", obra: "Mestres ambulantes (Maestros ambulantes), La América, Nova York", ano: 1884, morte: 1895, traducao: true, tema: "resistencia" },
  { id: "cicero-lei-suprema", texto: "Que o bem do povo seja a lei suprema.", autor: "Cícero", obra: "Das Leis (De Legibus), livro III, 8", ano: -51, aprox: true, morte: -43, traducao: true, tema: "politica" },
  { id: "cervantes-liberdade", texto: "A liberdade, Sancho, é um dos mais preciosos dons que os céus deram aos homens.", autor: "Miguel de Cervantes", obra: "Dom Quixote, parte II, cap. 58", ano: 1615, morte: 1616, traducao: true, tema: "literatura" },
  { id: "lovelace-maquina-analitica", texto: "A Máquina Analítica não pretende criar coisa alguma. Pode fazer tudo o que soubermos ordenar-lhe que faça.", autor: "Ada Lovelace", obra: "Notas à tradução do artigo de Menabrea sobre a Máquina Analítica, nota G", ano: 1843, morte: 1852, traducao: true, tema: "ciencia" },
  { id: "thoreau-lugar-do-justo", texto: "Sob um governo que prende qualquer pessoa injustamente, o verdadeiro lugar de um justo é também a prisão.", autor: "Henry David Thoreau", obra: "Desobediência Civil (Resistance to Civil Government)", ano: 1849, morte: 1862, traducao: true, tema: "resistencia" },
  { id: "cf-art5-expressao", texto: "É livre a expressão da atividade intelectual, artística, científica e de comunicação, independentemente de censura ou licença.", autor: "Texto oficial", obra: "Constituição da República Federativa do Brasil, art. 5º, IX", ano: 1988, morte: null, oficial: true, tema: "direitos" },
  { id: "locke-tirania", texto: "Onde termina a lei, começa a tirania.", autor: "John Locke", obra: "Segundo Tratado sobre o Governo Civil, cap. XVIII, § 202", ano: 1689, morte: 1704, traducao: true, tema: "politica" },
  { id: "tolstoi-familias", texto: "Todas as famílias felizes se parecem; cada família infeliz é infeliz à sua maneira.", autor: "Liev Tolstói", obra: "Anna Kariênina, parte I, cap. 1", ano: 1878, morte: 1910, traducao: true, tema: "literatura" },
  { id: "bacon-natureza-obedecendo", texto: "A natureza só se vence obedecendo-lhe.", autor: "Francis Bacon", obra: "Novo Órganon (Novum Organum), livro I, aforismo 3", ano: 1620, morte: 1626, traducao: true, tema: "ciencia" },
  { id: "gouges-mulher-livre", texto: "A mulher nasce livre e permanece igual ao homem em direitos.", autor: "Olympe de Gouges", obra: "Declaração dos Direitos da Mulher e da Cidadã, art. 1º", ano: 1791, morte: 1793, traducao: true, tema: "direitos" },
  { id: "hugo-ideias", texto: "Resiste-se à invasão dos exércitos; não se resiste à invasão das ideias.", autor: "Victor Hugo", obra: "História de um crime (Histoire d'un crime), Conclusão", ano: 1877, morte: 1885, traducao: true, tema: "resistencia" },
  { id: "epicteto-o-que-depende-de-nos", texto: "Das coisas, umas dependem de nós, outras não dependem de nós.", autor: "Epicteto", obra: "Manual (Encheirídion), 1", ano: 125, aprox: true, morte: 135, traducao: true, tema: "politica" },
  { id: "bilac-lingua-portuguesa", texto: "Última flor do Lácio, inculta e bela, / És, a um tempo, esplendor e sepultura.", autor: "Olavo Bilac", obra: "Tarde (edição póstuma), \"Língua Portuguesa\"", ano: 1919, morte: 1918, tema: "literatura" },
  { id: "mill-silenciar-uma-voz", texto: "Se toda a humanidade, menos uma pessoa, fosse de uma só opinião, a humanidade não teria mais direito de silenciar essa pessoa do que ela, se tivesse o poder, de silenciar a humanidade.", autor: "John Stuart Mill", obra: "Sobre a Liberdade, cap. II", ano: 1859, morte: 1873, traducao: true, tema: "direitos" },
  { id: "hipocrates-arte-longa", texto: "A vida é breve, a arte é longa, a ocasião fugidia, a experiência enganosa, o julgamento difícil.", autor: "Hipócrates", obra: "Aforismos, I, 1", ano: -400, aprox: true, morte: -370, traducao: true, tema: "ciencia" },
  { id: "bolivar-moral-e-luzes", texto: "Moral e luzes são as nossas primeiras necessidades.", autor: "Simón Bolívar", obra: "Discurso de Angostura", ano: 1819, morte: 1830, traducao: true, tema: "politica" },
  { id: "zola-dever-de-falar", texto: "Meu dever é falar; não quero ser cúmplice.", autor: "Émile Zola", obra: "Eu acuso! (J'accuse...!), L'Aurore, 13 de janeiro", ano: 1898, morte: 1902, traducao: true, tema: "resistencia" },
  { id: "cf-art205-educacao", texto: "A educação, direito de todos e dever do Estado e da família, será promovida e incentivada com a colaboração da sociedade, visando ao pleno desenvolvimento da pessoa, seu preparo para o exercício da cidadania e sua qualificação para o trabalho.", autor: "Texto oficial", obra: "Constituição da República Federativa do Brasil, art. 205", ano: 1988, morte: null, oficial: true, tema: "direitos" },
  { id: "shakespeare-ceu-e-terra", texto: "Há mais coisas entre o céu e a terra, Horácio, do que sonha a tua filosofia.", autor: "William Shakespeare", obra: "Hamlet, ato I, cena 5", ano: 1600, aprox: true, morte: 1616, traducao: true, tema: "literatura" },
  { id: "nabuco-escravidao", texto: "A escravidão permanecerá por muito tempo como a característica nacional do Brasil.", autor: "Joaquim Nabuco", obra: "O Abolicionismo", ano: 1883, morte: 1910, tema: "direitos" },
  { id: "marco-aurelio-enxame", texto: "O que não é bom para o enxame não é bom para a abelha.", autor: "Marco Aurélio", obra: "Meditações, VI, 54", ano: 175, aprox: true, morte: 180, traducao: true, tema: "politica" },
  { id: "oswald-tupi", texto: "Tupi, or not tupi, that is the question.", autor: "Oswald de Andrade", obra: "Manifesto Antropófago, Revista de Antropofagia, nº 1, maio de 1928", ano: 1928, morte: 1954, tema: "resistencia" },
  { id: "dante-virtude-e-conhecimento", texto: "Considerai a vossa origem: não fostes feitos para viver como brutos, mas para seguir virtude e conhecimento.", autor: "Dante Alighieri", obra: "Divina Comédia, Inferno, canto XXVI, versos 118-120", ano: 1320, aprox: true, morte: 1321, traducao: true, tema: "literatura" },
  { id: "dudh-art19", texto: "Todo ser humano tem direito à liberdade de opinião e expressão; este direito inclui a liberdade de, sem interferência, ter opiniões e de procurar, receber e transmitir informações e ideias por quaisquer meios e independentemente de fronteiras.", autor: "Texto oficial", obra: "Declaração Universal dos Direitos Humanos, art. 19 (grafia atualizada)", ano: 1948, morte: null, oficial: true, tema: "direitos" },
  { id: "bastiat-grande-ficcao", texto: "O Estado é a grande ficção através da qual todos se esforçam por viver à custa de todos.", autor: "Frédéric Bastiat", obra: "O Estado (L'État), Journal des Débats", ano: 1848, morte: 1850, traducao: true, tema: "politica" },
  { id: "sofocles-amor", texto: "Não nasci para compartilhar o ódio, mas o amor.", autor: "Sófocles", obra: "Antígona, verso 523", ano: -441, aprox: true, morte: -406, traducao: true, tema: "literatura" },
  { id: "paine-tempos-que-provam", texto: "Estes são os tempos que põem à prova a alma dos homens.", autor: "Thomas Paine", obra: "A Crise Americana (The American Crisis), nº 1", ano: 1776, morte: 1809, traducao: true, tema: "resistencia" },
  { id: "orwell-dois-mais-dois", texto: "Liberdade é a liberdade de dizer que dois mais dois são quatro. Concedido isso, todo o resto decorre.", autor: "George Orwell", obra: "1984, parte I, cap. 7", ano: 1949, morte: 1950, traducao: true, tema: "politica" },
  { id: "cf-art3-sociedade", texto: "Constituem objetivos fundamentais da República Federativa do Brasil construir uma sociedade livre, justa e solidária.", autor: "Texto oficial", obra: "Constituição da República Federativa do Brasil, art. 3º, I", ano: 1988, morte: null, oficial: true, tema: "direitos" },
  { id: "mario-macunaima", texto: "No fundo do mato-virgem nasceu Macunaíma, herói de nossa gente.", autor: "Mário de Andrade", obra: "Macunaíma, cap. I", ano: 1928, morte: 1945, tema: "literatura" },
  { id: "montaigne-barbarie", texto: "Cada um chama de barbárie o que não é do seu costume.", autor: "Michel de Montaigne", obra: "Ensaios, livro I, cap. 31 (\"Dos canibais\")", ano: 1580, morte: 1592, traducao: true, tema: "politica" },
  { id: "lincoln-governo-do-povo", texto: "Que o governo do povo, pelo povo, para o povo não desapareça da Terra.", autor: "Abraham Lincoln", obra: "Discurso de Gettysburg, 19 de novembro de 1863", ano: 1863, morte: 1865, traducao: true, tema: "direitos" },
  { id: "goethe-no-principio-a-acao", texto: "No princípio era a ação.", autor: "Johann Wolfgang von Goethe", obra: "Fausto, parte I, cena do gabinete de estudo", ano: 1808, morte: 1832, traducao: true, tema: "literatura" },
  { id: "luxemburgo-quem-pensa-diferente", texto: "A liberdade é sempre a liberdade de quem pensa de modo diferente.", autor: "Rosa Luxemburgo", obra: "A Revolução Russa (manuscrito de 1918)", ano: 1922, morte: 1919, traducao: true, tema: "direitos" },
  { id: "bonifacio-constituicao-e-escravidao", texto: "Como poderá haver uma Constituição liberal e duradoura num país continuamente habitado por uma multidão imensa de escravos brutais e inimigos?", autor: "José Bonifácio de Andrada e Silva", obra: "Representação à Assembleia Geral Constituinte sobre a escravatura", ano: 1823, morte: 1838, tema: "direitos" },
  { id: "seneca-adiar", texto: "Enquanto se adia, a vida passa.", autor: "Sêneca", obra: "Cartas a Lucílio, 1, 3", ano: 63, aprox: true, morte: 65, traducao: true, tema: "politica" },
  { id: "laboetie-resolvei-nao-servir", texto: "Decidi-vos a não mais servir, e eis-vos livres.", autor: "Étienne de La Boétie", obra: "Discurso da Servidão Voluntária", ano: 1548, aprox: true, morte: 1563, traducao: true, tema: "resistencia" },
  { id: "dickens-melhor-dos-tempos", texto: "Era o melhor dos tempos, era o pior dos tempos.", autor: "Charles Dickens", obra: "Um Conto de Duas Cidades, livro I, cap. 1", ano: 1859, morte: 1870, traducao: true, tema: "literatura" },
  { id: "spinoza-fim-do-estado", texto: "O verdadeiro fim do Estado é a liberdade.", autor: "Baruch Spinoza", obra: "Tratado Teológico-Político, cap. XX", ano: 1670, morte: 1677, traducao: true, tema: "politica" },
  { id: "confucio-justica-e-coragem", texto: "Ver o que é justo e não o fazer é falta de coragem.", autor: "Confúcio", obra: "Analectos, II, 24", ano: -450, aprox: true, morte: -479, traducao: true, tema: "politica" },
  { id: "wollstonecraft-poder-sobre-si", texto: "Não desejo que as mulheres tenham poder sobre os homens, mas sobre si mesmas.", autor: "Mary Wollstonecraft", obra: "Reivindicação dos Direitos da Mulher, cap. 4", ano: 1792, morte: 1797, traducao: true, tema: "direitos" },
  { id: "goncalves-dias-palmeiras", texto: "Minha terra tem palmeiras, / Onde canta o Sabiá; / As aves, que aqui gorjeiam, / Não gorjeiam como lá.", autor: "Gonçalves Dias", obra: "Primeiros Cantos, \"Canção do Exílio\"", ano: 1846, morte: 1864, tema: "literatura" },
  { id: "dddh-art16", texto: "Toda sociedade em que a garantia dos direitos não é assegurada, nem a separação dos poderes determinada, não tem Constituição.", autor: "Texto oficial", obra: "Declaração dos Direitos do Homem e do Cidadão (França), art. 16", ano: 1789, morte: null, oficial: true, traducao: true, tema: "direitos" },
  { id: "platao-castigo-dos-bons", texto: "O maior dos castigos é ser governado por alguém pior, quando não se quer governar.", autor: "Platão", obra: "A República, livro I, 347c", ano: -375, aprox: true, morte: -347, traducao: true, tema: "politica" },
  { id: "rui-triunfar-nulidades", texto: "De tanto ver triunfar as nulidades, de tanto ver prosperar a desonra, de tanto ver crescer a injustiça, de tanto ver agigantarem-se os poderes nas mãos dos maus, o homem chega a desanimar da virtude, a rir-se da honra, a ter vergonha de ser honesto.", autor: "Rui Barbosa", obra: "Discurso no Senado Federal, 17 de dezembro de 1914", ano: 1914, morte: 1923, tema: "resistencia" },
  { id: "cicero-servos-das-leis", texto: "Somos todos servos das leis para podermos ser livres.", autor: "Cícero", obra: "Em defesa de Cluêncio (Pro Cluentio), 146", ano: -66, morte: -43, traducao: true, tema: "direitos" },
  { id: "tucidides-oficio-publico", texto: "Só nós consideramos não pacato, mas inútil, quem não toma parte na vida pública.", autor: "Tucídides", obra: "História da Guerra do Peloponeso, II, 40 (Oração fúnebre de Péricles)", ano: -400, aprox: true, morte: -400, traducao: true, tema: "politica" },
  { id: "declaracao-independencia-eua", texto: "Consideramos estas verdades como evidentes por si mesmas: que todos os homens são criados iguais e dotados pelo Criador de certos direitos inalienáveis, entre os quais a vida, a liberdade e a busca da felicidade.", autor: "Texto oficial", obra: "Declaração de Independência dos Estados Unidos", ano: 1776, morte: null, oficial: true, traducao: true, tema: "direitos" },
]);
