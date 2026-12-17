# Monitor de Buscas 24h — versão independente

Aplicativo **separado do Muse**: o servidor dele faz as buscas sozinho, 24 horas,
até você mandar parar. Já vem com o monitoramento do **PlayStation 5** e alerta
se ficar **abaixo de R$ 3.000** — falta só colar os links das lojas.

## O que ele faz
- Você cadastra buscas com nome, preço-limite, intervalo (padrão: de hora em hora)
  e os links das páginas do produto nas lojas que quiser acompanhar.
- O servidor lê o preço publicado em cada página (JSON-LD/meta/R$ visível),
  guarda o histórico e, quando o menor preço cruza o seu limite, cria um alerta
  destacado no app + notificação no aparelho (com o app aberto/permitido) e,
  se você configurar, um POST para um webhook seu (`ALERT_WEBHOOK_URL`).
- Botões de **Parar/Retomar**, **Verificar agora** e **Excluir** em cada busca.

## Como rodar (escolha um caminho)

### 1. No seu computador (teste rápido)
Precisa do Node.js 18+ (nodejs.org). Na pasta do app:
```
node server.js
```
Abra http://localhost:3000. Ele busca enquanto o computador estiver ligado.

### 2. Num servidor sempre ligado (24h de verdade)
É o caminho pra buscar com o celular/computador fechados. Qualquer hospedagem
que rode Node ou Docker serve (VPS, Render, Railway, Fly.io etc.):
- **Docker:** `docker build -t monitor-buscas . && docker run -d -p 3000:3000 -v monitor-data:/data monitor-buscas`
- **Node direto:** comando de início `node server.js`, porta na variável `PORT`.

Recomendado ao publicar na internet: defina `ACCESS_TOKEN=uma-senha-sua`
(o app pede esse token) e sirva por HTTPS (a hospedagem costuma dar o certificado).

### 3. Instalar no celular (ícone na tela inicial, fora do Muse)
Com o app hospedado em HTTPS:
- **iPhone (Safari):** abra o endereço → Compartilhar → **Adicionar à Tela de Início**.
- **Android (Chrome):** abra o endereço → menu ⋮ → **Instalar aplicativo**.

Ele abre como aplicativo próprio, sem passar pelo Muse.

## Limites honestos
- **App Store/Google Play:** este pacote não está nas lojas. Publicar lá exige
  conta de desenvolvedor sua (Apple US$ 99/ano; Google US$ 25 uma vez), revisão
  das lojas e assinatura do app. O código aqui é a base que pode ser empacotada
  (ex.: Capacitor) quando você quiser dar esse passo.
- **24h exige o servidor ligado** em algum lugar (caminho 2). Nenhum app de
  celular busca sozinho com o aparelho desligado — quem busca é o servidor.
- Algumas lojas bloqueiam leitura automática ou mostram preço só após login/
  JavaScript; nesses links o app registra o erro e segue nos outros. Confira
  sempre o preço final na loja antes de comprar.
- Notificação com o app fechado depende de webhook configurado por você
  (ex.: um serviço que encaminhe para Telegram/e-mail). Sem webhook, o alerta
  fica destacado no app e notifica quando ele estiver aberto.

## Testes
```
node --test
```

## Passo a passo no Render (grátis) + iPhone

Este pacote já vem com `render.yaml`: o Render cria o serviço sozinho, sem você
configurar comandos.

1. **GitHub:** crie um repositório novo (pode ser privado), ex. `monitor-buscas`.
   Na página do repositório: **Add file → Upload files** e arraste **o conteúdo
   desta pasta** (não o zip): `server.js`, `package.json`, `render.yaml`,
   `Dockerfile`, `README.md` e as pastas `public/` e `test/`. Confirme em
   **Commit changes**.
2. **Render:** **New → Blueprint**, conecte o GitHub, escolha o repositório.
   Ele lê o `render.yaml` e mostra o serviço `monitor-buscas-24h` no plano
   **free**. Se pedir `PS5_URLS`, cole os links das lojas do PS5 separados por
   vírgula (ou deixe para preencher depois em Environment). Clique em
   **Apply/Deploy** e espere ficar **Live**.
3. **Token:** no serviço criado, aba **Environment** → `ACCESS_TOKEN` (ícone do
   olho mostra o valor). É a senha do seu app: não compartilhe.
4. **Instalar no iPhone:** abra o endereço `https://monitor-buscas-24h.onrender.com`
   (o seu pode variar) no **Safari**, informe o token quando o app pedir, depois
   **Compartilhar → Adicionar à Tela de Início**. Vira ícone de app, fora do Muse.
5. **Despertador (importante no plano grátis):** o Render free dorme após
   15 min sem visitas e, ao dormir, apaga o disco temporário. Duas proteções já
   estão neste pacote: os links do PS5 ficam em `PS5_URLS` (voltam sozinhos a
   cada reinício) e existe o endereço público `/healthz`. Para ele não dormir,
   crie uma conta grátis num serviço de ping (ex.: cron-job.org) e agende um
   acesso a `https://SEU-ENDERECO.onrender.com/healthz` a cada 10 minutos.
   Um serviço só, ligado o mês todo, cabe nas 750 horas grátis mensais do Render.
   Histórico e buscas criadas só dentro do app (fora de `PS5_URLS`) podem se
   perder num reinício — por isso o PS5, que é o principal, fica no ambiente.
