import { LEASE_MS, pausedError } from "./shared.mjs";

export const emptyState = () => ({ workspaces: [], owner: "agent" });

export class Workspaces {
  constructor(state, removeTab, save, now = Date.now) {
    this.state = state;
    this.removeTab = removeTab;
    this.save = save;
    this.now = now;
  }
  find(key, mode) {
    return this.state.workspaces.find((item) => (item.id === key || item.name === key) && (!mode || item.mode === mode));
  }
  forTab(tabId) { return this.state.workspaces.find((item) => item.tabs.includes(tabId)); }
  enter(name, mode, clientId, { create = true, keep = false } = {}) {
    let item = this.find(name, mode);
    if (!item && create) {
      item = { id: `agent-${crypto.randomUUID()}`, name, mode, keep, tabs: [], leases: [], groupId: null, windowId: null };
      this.state.workspaces.push(item);
    }
    if (!item) throw new Error("Chrome Agent workspace not found");
    if (keep) item.keep = true;
    this.renew(item, clientId, true);
    return item;
  }
  renew(item, clientId, add = false) {
    if (!item || !clientId) return false;
    const lease = item.leases.find((entry) => entry.clientId === clientId);
    if (lease && (lease.expires > this.now() || add)) lease.expires = this.now() + LEASE_MS;
    else if (lease) return false;
    else if (add) item.leases.push({ clientId, expires: this.now() + LEASE_MS });
    else return false;
    return true;
  }
  async release(clientId, key, keep) {
    const item = key ? this.find(key) : null;
    for (const target of item ? [item] : key ? [] : [...this.state.workspaces]) {
      if (!target.leases.some((entry) => entry.clientId === clientId)) continue;
      if (keep) target.keep = true;
      target.leases = target.leases.filter((entry) => entry.clientId !== clientId);
    }
    await this.sweep();
    return { ok: true, removed: Boolean(item && !this.find(item.id)), removedUuid: item && !this.find(item.id) ? item.id : null };
  }
  async remove(item) {
    if (this.state.owner === "user") throw pausedError();
    for (const tabId of [...item.tabs]) {
      if (this.state.owner === "user") break;
      if (await this.removeTab(tabId)) item.tabs = item.tabs.filter((id) => id !== tabId);
    }
    if (!item.tabs.length && this.state.owner !== "user") {
      this.state.workspaces = this.state.workspaces.filter((entry) => entry !== item);
    }
    await this.save();
    return !this.find(item.id);
  }
  async sweep() {
    for (const item of [...this.state.workspaces]) {
      item.leases = item.leases.filter((entry) => entry.expires > this.now());
      if (!item.keep && !item.leases.length && this.state.owner !== "user") await this.remove(item);
    }
    await this.save();
  }
  forget(tabId) {
    for (const item of this.state.workspaces) item.tabs = item.tabs.filter((id) => id !== tabId);
  }
}
