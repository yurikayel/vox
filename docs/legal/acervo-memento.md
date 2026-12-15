# Acervo do post memento: critérios de entrada

> **Status:** canônico (registro de critérios) · **Owner:** mantenedor · **Revisado:** 2026-12-15

O post memento mostra uma citação de domínio público num cartão quadrado, na Praça e no perfil memento de cada autor (`#/memento/<slug>`). As citações moram em `client/js/data/frases-dominio-publico.js`, curadas à mão. `tests/frase-do-dia.test.js` confere os critérios abaixo, e `tests/memento-fit.test.js` confere que cada citação cabe no cartão. Os retratos têm registro próprio em [atribuições das fotos dos autores](./atribuicoes-fotos-autores.md).

## Critérios

- **Domínio público.** O autor morreu há mais de 70 anos (Lei 9.610/1998, art. 41: o prazo conta de 1º de janeiro do ano seguinte à morte; o acervo só aceita morte até 1955). A outra porta é o texto oficial sem proteção (Lei 9.610, art. 8º, IV), marcado `oficial: true` e com `morte: null`.
- **Português.** O texto é original em português ou uma tradução própria curta (`traducao: true`) feita do original. Nunca é cópia de tradução de terceiros. O campo `traducao` fica no dado e não aparece no cartão.
- **Fonte verificável.** Toda citação tem `obra` e `ano`. `aprox: true` marca o ano aproximado, e o ano antes da era comum é negativo.
- **Sem apócrifas.** Ficam de fora as frases famosas de atribuição duvidosa: "Discordo do que dizes, mas defenderei até a morte o teu direito de dizê-lo" é de 1906 e não de Voltaire; "Para o triunfo do mal basta que os bons não façam nada" não tem fonte em Burke; "E pur si muove" é atribuída a Galileu sem documento; "Somos o que repetidamente fazemos" é de Will Durant e não de Aristóteles. Na dúvida, não entra.
- **Sem propaganda partidária.** O acervo mistura pensamento político de várias tradições, literatura, direitos, ciência e resistência cultural.
- **Cabe no cartão.** A citação cabe no menor cartão real com a letra de 15 px, sem corte. O menor cartão é o do perfil a 320 px de tela (288 px); a guarda usa 280 px para dar folga às serifas de cada aparelho. `tests/memento-fit.test.js` estima a quebra de linha e `e2e/test_memento_e2e.py` mede no navegador com o CSS real. A que não cabe é encurtada para um trecho fiel do original, com "trecho" na obra, ou sai do acervo. Se mesmo assim uma citação não couber (tela menor, outra fonte), o encaixe tira a marca `data-fit` e o cartão cresce em vez de cortar.

## Perfil memento

Cada autor do acervo vira um perfil memento, com o slug do nome sem acento, em minúsculas e com hífen. Os textos oficiais ficam juntos no perfil `texto-oficial`. Só o cabeçalho do perfil mostra os anos de nascimento e de morte; o ano de nascimento está em `client/js/data/mementos.js`.
