import { PermissionFlagsBits, Team, type Client, type Message } from "discord.js";

export class Permissions {
  private readonly owners = new Set<string>();

  constructor(extraOwnerIds: string[] = []) {
    for (const id of extraOwnerIds) this.owners.add(id);
  }

  async loadApplicationOwners(client: Client): Promise<void> {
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
