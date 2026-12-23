MAIN=src/site/server.ts
MEMORY=1024
VERSION=recommended
DISPLAY_NAME=SlideDex Site
DESCRIPTION=Site do SlideDex: mapa de Pallet Town a Viridian City, Pokédex, golpes e itens em pt-BR.
SUBDOMAIN=slidedex
AUTORESTART=true
START=node --max-semi-space-size=2 --expose-gc --import tsx src/site/server.ts
ID=ca6dd944094946cabf6195ea9258ce4a
