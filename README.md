# PrintFlow

PrintFlow — gestão completa para impressão 3D: pedidos, orçamentos, estoque de filamentos, financeiro, vitrine, consignados, calculadora 3D e Studio 3D com conversor 3MF/STL/OBJ, corte, pintura e geradores de objetos em STL.

Plataforma pessoal em português para makers de impressão 3D, com Central de funções em 7 grupos: Pedidos, Gestão, Ensino, Ferramentas, Gerador de Objetos, Ferramentas 3D e Configuração.

## O que tem

- **Dashboard:** pedidos ativos, receita do mês, estoque baixo, atrasados, gráfico e pedidos recentes.
- **Pedidos:** Em Andamento, Finalizados, Estatísticas, Calendário e Novo Pedido.
- **Gestão:** Estoque, Financeiro, Orçamento, Vitrine a partir do estoque e Consignados com comissão e lojas parceiras.
- **Ensino:** Aulas e Manuais.
- **Ferramentas:** Calculadora 3D, Escala, Mix Filamento, Mix de Cores, Prompts IA, Links Úteis, Conversor 3MF, Checklist 3D, Otimizador, Cores sem Limites, Checklist de Peças e Separador de Blocos.
- **Gerador de Objetos:** Jarros, Coleira PET, Chaveiros, Letreiros (planejador, sem STL), Gerador de Caixas, QR Code, Logo 3D e Troféus e Medalhas — com download real de STL em 7 dos 8 geradores.
- **Ferramentas 3D / Studio 3D:** visualizador Three.js, conversão STL/OBJ/3MF, corte por plano X/Y/Z com tampas, pintura por face e exportação OBJ/PLY/3MF.
- **Clientes:** cadastro com link direto para o WhatsApp.
- **Configurações:** nome da oficina e WhatsApp, usados no orçamento e na vitrine.

## Rodar localmente

```bash
cp .env.example .env
# edite o .env com uma senha forte
docker compose up -d --build
# abra http://localhost
```

Sem Docker:

```bash
npm install
DATABASE_URL=postgres://usuario:senha@localhost:5432/printflow npm start
```

## Deploy na VPS Linux (HostGator)

1. Aponte o DNS do seu domínio para o IP da VPS.
2. Na VPS, instale Docker e Docker Compose, clone o repo em `/opt/printflow` e crie o `.env`.
3. Rode `./deploy.sh`.
4. Emita o certificado SSL:
```bash
docker compose run --rm certbot certonly --webroot -w /var/www/certbot -d SEU-DOMINIO --email SEU-EMAIL --agree-tos --non-interactive
```
5. Descomente o bloco 443 em `nginx.conf` e rode `docker compose restart nginx`.

Deploy automático: a cada push na `main`, o GitHub Actions roda `.github/workflows/deploy.yml` por SSH. Configure os 5 Secrets no repo (Settings > Secrets and variables > Actions): `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_PORT`, `DOMAIN`.

## Teste na VPS (2 minutos)

1. Abra o site e crie um pedido e um cliente — devem persistir depois de recarregar.
2. `curl http://localhost/api/health` deve responder `{"status":"ok"}`.
3. Gerador de Jarros → “Gerar e baixar o STL do jarro” → deve baixar `jarro-parametrico.stl`.
4. QR Code → “Gerar placa 3D (STL)” → deve baixar `qr-code-3d.stl`.
5. Confira que cada STL tem mais de 84 bytes e abre no fatiador.

## Backup

```bash
./backup.sh
```

## Licença

MIT — veja `LICENSE`.
