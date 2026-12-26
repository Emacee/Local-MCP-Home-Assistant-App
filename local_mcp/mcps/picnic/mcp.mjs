// Picnic groceries, through the owner's own account.
import path from "node:path";
import { pathToFileURL } from "node:url";

export const TOOLS = {
  shopping: { mode: "read", option: null, tools: [
    "picnic_search", "picnic_get_promotions", "picnic_get_suggestions", "picnic_get_product_details",
    "picnic_get_image", "picnic_get_recipe", "picnic_browse_recipes", "picnic_get_saved_recipes",
    "picnic_get_own_recipes", "picnic_get_recipe_ingredients", "picnic_get_multiple_recipe_ingredients",
    "picnic_build_shopping_list", "picnic_find_meal_combinations", "picnic_get_cart",
    "picnic_get_delivery_slots", "picnic_get_deliveries", "picnic_get_delivery",
    "picnic_get_delivery_position", "picnic_get_delivery_scenario", "picnic_get_order_status",
  ] },
  account: { mode: "read", option: "allow_account_details", tools: [
    "picnic_get_user_details", "picnic_get_user_info", "picnic_get_payment_profile",
    "picnic_get_wallet_transactions", "picnic_get_wallet_transaction_details",
  ] },
  cart: { mode: "write", option: "allow_cart_changes", tools: [
    "picnic_add_to_cart", "picnic_remove_from_cart", "picnic_clear_cart",
    "picnic_add_recipe_to_cart", "picnic_remove_recipe_from_cart",
    "picnic_save_recipe", "picnic_unsave_recipe",
  ] },
  delivery: { mode: "write", option: "allow_delivery_changes", tools: [
    "picnic_set_delivery_slot", "picnic_cancel_delivery", "picnic_rate_delivery",
    "picnic_send_delivery_invoice_email",
  ] },
};
const groupOf = new Map(Object.values(TOOLS).flatMap((group) => group.tools.map((tool) => [tool, group])));
const on = (group, options) => group.option === null || options[group.option] === true;

export default {
  id: "picnic",
  title: "Picnic",
  uid: 2003,
  modes: (options) => (Object.values(TOOLS).some((g) => g.mode === "write" && on(g, options)) ? ["read", "write"] : ["read"]),
  // Runs inside its worker and shares its MCP SDK (core/inprocess.mjs).
  entry: (folder) => ({ entry: pathToFileURL(path.join(folder, "server/server.mjs")).href }),
  env: (options, home) => ({
    PICNIC_USERNAME: String(options.email ?? "").trim(),
    PICNIC_PASSWORD: String(options.password ?? ""),
    PICNIC_COUNTRY_CODE: options.country_code ?? "NL",
    PICNIC_SESSION_FILE: path.join(home, "session.json"),
    PICNIC_DEVICE_FILE: path.join(home, "device.json"),
    ENABLE_HTTP_SERVER: "false",
  }),
  // Every start checks the login, and one hiccup of the network then becomes a
  // new login with password and maybe a 2FA code. So it doesn't sleep.
  keepRunning: (options) => Boolean(options.email && options.password),
  secrets: (options) => [options.password, options.email].filter(Boolean),
  classify(tool, options) {
    if (/^picnic_(generate|verify)_2fa_code$/.test(tool.name)) return { reason: "alleen via de statuspagina" };
    const group = groupOf.get(tool.name);
    if (!group) return {};
    return on(group, options) ? { mode: group.mode } : { reason: `uitgeschakeld: ${group.option}` };
  },
  // The hub_* names are answered by server.mjs and are in no tool list.
  status: async ({ call }) => [JSON.parse((await call("hub_status")).text)],
  actions: {
    send_2fa: { label: "Stuur 2FA-code per sms", run: async ({ call }) => (await call("hub_send_2fa")).text },
    verify_2fa: { label: "Verifieer code", input: "code uit de sms", run: async ({ call }, code) => (await call("hub_verify_2fa", { code })).text },
    relogin: { label: "Opnieuw inloggen", run: async ({ call }) => (await call("hub_relogin")).text },
  },
};
