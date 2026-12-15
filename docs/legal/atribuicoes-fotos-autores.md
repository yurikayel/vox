# Atribuições das fotos dos autores (post memento)

> **Status:** canônico (registro de atribuições) · **Owner:** mantenedor · **Revisado:** 2026-12-08

O post memento, na Praça e no perfil memento, mostra o retrato do autor da citação de fundo e no avatar. Os critérios do acervo de citações estão em [acervo-memento.md](./acervo-memento.md). Este arquivo registra a origem e a licença de cada retrato em `client/images/autores/`, e quais autores do acervo (`client/js/data/frases-dominio-publico.js`) ficam sem foto. `tests/frase-do-dia.test.js` confere que cada foto do app tem uma linha aqui, com licença livre e link de origem.

## Regra

- Só entra retrato de **domínio público** ou **CC0**, com a licença lida na página do arquivo na Wikimedia Commons em 8 de dezembro de 2026 (campo "licença" dos metadados do arquivo). Pintura, gravura e litografia de autor morto há mais de 70 anos, e fotografia antiga com a licença de domínio público marcada na Commons.
- Fica de fora o que está sob CC BY-SA (exige compartilhar a obra derivada pela mesma licença), foto de busto ou estátua feita em tempo recente, retrato de autenticidade disputada, imagem de origem ou autoria duvidosa e qualquer foto de pessoa falecida há menos de 70 anos sem licença clara. Na dúvida, o autor fica sem foto e o cartão mostra o monograma.
- Cada arquivo do app é um recorte do original, em preto e branco, 200×250 px, WebP. Nenhum passa de 25 KB. Eles ficam fora do `SHELL_ASSETS`: a Praça funciona offline e, sem a foto, o cartão mostra o monograma do autor.
- A licença de domínio público não pede atribuição; ela é registrada aqui por transparência e para quem quiser conferir a origem. O CC0 também não pede.

## Retratos em uso (40)

| Autor retratado | Arquivo no app | Autor da imagem | Data do original | Licença | Origem (Wikimedia Commons) |
| --- | --- | --- | --- | --- | --- |
| Machado de Assis | `images/autores/machado-de-assis.webp` | Marc Ferrez; restauração digital de Adam Cuerden | 1890 | Domínio público | <https://commons.wikimedia.org/wiki/File:Machado_de_Assis_by_Marc_Ferrez.jpg> |
| Castro Alves | `images/autores/castro-alves.webp` | Alberto Henschel | c. 1870 | Domínio público | <https://commons.wikimedia.org/wiki/File:Alberto_Henschel_-_Castro_Alves.jpg> |
| Fiódor Dostoiévski | `images/autores/dostoievski.webp` | Constantin Shapiro | 1879 | Domínio público | <https://commons.wikimedia.org/wiki/File:Dostoevsky.jpg> |
| Charles Darwin | `images/autores/darwin.webp` | Maull & Fox (Henry Maull e John Fox) | c. 1854 | Domínio público | <https://commons.wikimedia.org/wiki/File:Charles_Darwin_seated_crop.jpg> |
| Rui Barbosa | `images/autores/rui-barbosa.webp` | Fitz Gerald | início do século XX (a origem registra 1907 e 1919) | Domínio público | <https://commons.wikimedia.org/wiki/File:Ruy_Barbosa_1907.jpg> |
| Frederick Douglass | `images/autores/douglass.webp` | George Kendall Warren | c. 1879 | Domínio público | <https://commons.wikimedia.org/wiki/File:Frederick_Douglass_(circa_1879).jpg> |
| Jean-Jacques Rousseau | `images/autores/rousseau.webp` | Maurice Quentin de La Tour (pastel) | terceiro quarto do século XVIII | Domínio público | <https://commons.wikimedia.org/wiki/File:Jean-Jacques_Rousseau_(painted_portrait).jpg> |
| Fernando Pessoa | `images/autores/pessoa.webp` | autoria não registrada na origem | 1914 | Domínio público | <https://commons.wikimedia.org/wiki/File:Pessoa_chapeu.jpg> |
| Isaac Newton | `images/autores/newton.webp` | Godfrey Kneller (pintura) | 1689 | Domínio público | <https://commons.wikimedia.org/wiki/File:Portrait_of_Sir_Isaac_Newton,_1689_(brightened).jpg> |
| Rabindranath Tagore | `images/autores/tagore.webp` | Generalstabens litografiska anstalt | 1909 | Domínio público | <https://commons.wikimedia.org/wiki/File:Rabindranath_Tagore_in_1909.jpg> |
| Montesquieu | `images/autores/montesquieu.webp` | gravura a partir de Jacques-Antoine Dassier | século XVIII | Domínio público | <https://commons.wikimedia.org/wiki/File:Charles_Montesquieu.jpg> |
| Virginia Woolf | `images/autores/woolf.webp` | George Charles Beresford | 1902 | Domínio público | <https://commons.wikimedia.org/wiki/File:George_Charles_Beresford_-_Virginia_Woolf_in_1902.jpg> |
| Louis Pasteur | `images/autores/pasteur.webp` | Paul Nadar; edição digital de Crisco | antes de 1895 | Domínio público | <https://commons.wikimedia.org/wiki/File:Louis_Pasteur,_foto_av_Paul_Nadar,_Crisco_edit.jpg> |
| Immanuel Kant | `images/autores/kant.webp` | Johann Gottlieb Becker (pintura) | 1768 | Domínio público | <https://commons.wikimedia.org/wiki/File:Immanuel_Kant_-_Gemaelde_1.jpg> |
| Euclides da Cunha | `images/autores/euclides-da-cunha.webp` | autoria desconhecida | c. 1900 | Domínio público | <https://commons.wikimedia.org/wiki/File:Euclides_da_Cunha.jpg> |
| José Martí | `images/autores/marti.webp` | Secretaría de Instrucción Pública y Bellas Artes (Cuba) | 1875 | CC0 1.0 (dedicação ao domínio público) | <https://commons.wikimedia.org/wiki/File:Jos%C3%A9_Mart%C3%AD_retrato_hecho_en_M%C3%A9xico_1875.jpg> |
| Ada Lovelace | `images/autores/lovelace.webp` | Antoine Claudet (daguerreótipo) | c. 1843 | Domínio público | <https://commons.wikimedia.org/wiki/File:Ada_Lovelace_daguerreotype_by_Antoine_Claudet_1843_-_cropped.png> |
| Henry David Thoreau | `images/autores/thoreau.webp` | Benjamin D. Maxham | 1856 | Domínio público | <https://commons.wikimedia.org/wiki/File:Benjamin_D._Maxham_-_Henry_David_Thoreau_-_Restored_-_greyscale_-_straightened.jpg> |
| John Locke | `images/autores/locke.webp` | Godfrey Kneller (pintura) | 1697 | Domínio público | <https://commons.wikimedia.org/wiki/File:JohnLocke.png> |
| Liev Tolstói | `images/autores/tolstoi.webp` | Serguei Prokudin-Gorski | 1908 | Domínio público | <https://commons.wikimedia.org/wiki/File:L.N.Tolstoy_Prokudin-Gorsky.jpg> |
| Francis Bacon | `images/autores/bacon.webp` | John Vanderbank (pintura, retrato póstumo) | c. 1731 | Domínio público | <https://commons.wikimedia.org/wiki/File:Francis_Bacon,_Viscount_St_Alban_from_NPG_(2).jpg> |
| Olympe de Gouges | `images/autores/gouges.webp` | Alexander Kucharsky (pintura) | século XVIII | Domínio público | <https://commons.wikimedia.org/wiki/File:Olympe_de_Gouges.png> |
| Victor Hugo | `images/autores/hugo.webp` | Walery (Stanisław Julian Ostroróg) | c. 1875 | Domínio público | <https://commons.wikimedia.org/wiki/File:Victor_Hugo.jpg> |
| Olavo Bilac | `images/autores/bilac.webp` | autoria desconhecida | c. 1895 | Domínio público | <https://commons.wikimedia.org/wiki/File:Olavo_Bilac_2.jpg> |
| John Stuart Mill | `images/autores/mill.webp` | London Stereoscopic Company | c. 1870 | Domínio público | <https://commons.wikimedia.org/wiki/File:John_Stuart_Mill_by_London_Stereoscopic_Company,_c1870.jpg> |
| Simón Bolívar | `images/autores/bolivar.webp` | Ricardo Acevedo Bernal (pintura) | século XX (o pintor morreu em 1930) | Domínio público | <https://commons.wikimedia.org/wiki/File:Sim%C3%B3n_Bol%C3%ADvar_by_Ricardo_Acevedo_Bernal.jpg> |
| Émile Zola | `images/autores/zola.webp` | Émile Zola (conforme a origem) | 1902 | Domínio público | <https://commons.wikimedia.org/wiki/File:Emile_Zola_1902.jpg> |
| Joaquim Nabuco | `images/autores/nabuco.webp` | autoria desconhecida | 1902 | Domínio público | <https://commons.wikimedia.org/wiki/File:Joaquim_Nabuco_-_1902.jpg> |
| Frédéric Bastiat | `images/autores/bastiat.webp` | Émile Desmaisons; litografia de Auguste-Hilaire Léveillé | 1848 | Domínio público | <https://commons.wikimedia.org/wiki/File:Bastiat.jpg> |
| Thomas Paine | `images/autores/paine.webp` | Auguste Millière, a partir de George Romney e William Sharp | c. 1876 | Domínio público | <https://commons.wikimedia.org/wiki/File:Thomas_Paine_rev1.jpg> |
| Michel de Montaigne | `images/autores/montaigne.webp` | autoria desconhecida (pintura) | década de 1570 | Domínio público | <https://commons.wikimedia.org/wiki/File:Portrait_of_Michel_de_Montaigne,_circa_unknown.jpg> |
| Abraham Lincoln | `images/autores/lincoln.webp` | Alexander Gardner | 8 de novembro de 1863 | Domínio público | <https://commons.wikimedia.org/wiki/File:Abraham_Lincoln_O-77_matte_collodion_print.jpg> |
| Johann Wolfgang von Goethe | `images/autores/goethe.webp` | Joseph Karl Stieler (pintura) | 1828 | Domínio público | <https://commons.wikimedia.org/wiki/File:Goethe_(Stieler_1828).jpg> |
| Rosa Luxemburgo | `images/autores/luxemburgo.webp` | autoria desconhecida | c. 1910 | Domínio público | <https://commons.wikimedia.org/wiki/File:Rosa_Luxemburg.jpg> |
| José Bonifácio de Andrada e Silva | `images/autores/jose-bonifacio.webp` | S. A. Sisson | 1857 a 1863 | Domínio público | <https://commons.wikimedia.org/wiki/File:Jose_bonifacio_de_andrada_e_silva_(cropped).jpg> |
| Charles Dickens | `images/autores/dickens.webp` | Jeremiah Gurney | 1867 a 1868 | Domínio público | <https://commons.wikimedia.org/wiki/File:Dickens_Gurney_head.jpg> |
| Baruch Spinoza | `images/autores/spinoza.webp` | anônimo (pintura) | c. 1665 | Domínio público | <https://commons.wikimedia.org/wiki/File:Spinoza.jpg> |
| Mary Wollstonecraft | `images/autores/wollstonecraft.webp` | John Opie (pintura) | c. 1797 | Domínio público | <https://commons.wikimedia.org/wiki/File:Mary_Wollstonecraft_by_John_Opie_(c._1797).jpg> |
| Gonçalves Dias | `images/autores/goncalves-dias.webp` | autoria desconhecida | c. 1855 | Domínio público | <https://commons.wikimedia.org/wiki/File:Gon%C3%A7alves_dias.jpg> |
| Galileu Galilei | `images/autores/galileu.webp` | Justus Sustermans (pintura) | 1636 a 1640 | Domínio público | <https://commons.wikimedia.org/wiki/File:Justus_Sustermans_-_Portrait_of_Galileo_Galilei,_1636.jpg> |

Os retratos de Francis Bacon (pintura de cerca de 1731, 105 anos depois da morte dele) e de outros autores antigos são retratos póstumos ou de época; valem como imagem do autor, não como prova de aparência.

## Autores do acervo sem foto livre (monograma)

| Autor | Motivo |
| --- | --- |
| Texto oficial (Constituição, Declaração Universal dos Direitos Humanos, Declaração dos Direitos do Homem e do Cidadão, Declaração de Independência dos EUA, Lei Áurea) | Não há autor a retratar. O cartão mostra o símbolo "§". |
| Aristóteles, Platão, Sócrates (citado em Platão), Cícero, Epicteto, Marco Aurélio, Sêneca, Sófocles, Tucídides, Hipócrates, Confúcio | Antiguidade: só existem bustos e imagens idealizadas feitos séculos depois, sem semelhança conhecida. As fotos de busto na Commons para Cícero, Marco Aurélio, Sêneca e Sócrates são CC BY-SA e ficaram de fora. |
| Étienne de La Boétie | Só há foto recente de estátua, sob CC BY-SA 4.0. |
| William Shakespeare, Miguel de Cervantes, Dante Alighieri | Os retratos conhecidos têm autenticidade disputada (Chandos, atribuído a Jáuregui) ou são imaginados (Botticelli). |
| Oswald de Andrade (m. 1954), Mário de Andrade (m. 1945) | As fotos da Commons são de baixa resolução e sem autoria registrada; a lei brasileira conta a fotografia a partir da publicação, e a origem não está documentada. |
| George Orwell (m. 1950) | A foto da Commons (cartão de imprensa de 1943) tem base de domínio público discutível. |

Para incluir um destes autores, a foto precisa de licença clara (domínio público ou CC0) e de uma linha na tabela de cima.

## Como acrescentar um retrato

1. Ache o arquivo na Commons e leia a licença na página dele; só vale domínio público ou CC0.
2. Recorte em 4:5, converta para preto e branco e salve em WebP 200×250, até 25 KB, em `client/images/autores/<nome>.webp`.
3. Acrescente o autor em `FOTOS_AUTORES` (`client/js/data/frases-dominio-publico.js`) e uma linha na tabela acima.
4. Rode `node --test tests/frase-do-dia.test.js`.
