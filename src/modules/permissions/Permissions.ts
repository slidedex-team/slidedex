import { PermissionFlagsBits, Team, type Client, type Message } from "discord.js";

export class Permissions {
  private readonly owners = new Set<string>();
  private loading: Promise<void> | undefined;

  /** Com a lista de donos (config/env.ts), só ela vale: o dono do app no Discord não entra por fora. */
  constructor(ownerIds: string[] = []) {
    for (const id of ownerIds) this.owners.add(id);
    if (ownerIds.length) this.loading = Promise.resolve();
  }

  /** Sem a lista, pergunta ao Discord quem é o dono do app: uma vez só, mesmo com mais de um lugar esperando (se falhar, a próxima tenta de novo). */
  loadApplicationOwners(client: Client): Promise<void> {
    this.loading ??= this.fetchOwners(client).catch((error: unknown) => {
      this.loading = undefined;
      throw error;
    });
    return this.loading;
  }

  private async fetchOwners(client: Client): Promise<void> {
    const owner = (await client.application?.fetch())?.owner;
    if (owner instanceof Team) for (const member of owner.members.values()) this.owners.add(member.id);
    else if (owner) this.owners.add(owner.id);
  }

  isOwner(userId: string): boolean {
    return this.owners.has(userId);
  }

  canManage(message: Message<true>): boolean {
    return this.isOwner(message.author.id) || Boolean(message.member?.permissions.has(PermissionFlagsBits.ManageGuild));
  }

  get ownerIds(): string[] {
    return [...this.owners];
  }
}
