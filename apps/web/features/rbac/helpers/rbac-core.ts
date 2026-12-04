export const OWNER_ROLE = "OWNER" as const;
export const EDITABLE_ROLES = ["ADMIN", "CASHIER", "SALES", "INVENTORY"] as const;
export const ALL_ROLES = [OWNER_ROLE, ...EDITABLE_ROLES] as const;
export const ACTIONS = ["create", "read", "update", "delete"] as const;
export const PAGE_ACTION = "access" as const;
export const PAGE_SCOPE = "page" as const;
export const RESOURCE_SCOPE = "resource" as const;
export const OWNER_LOCKED_RESOURCE_TARGETS: ReadonlySet<string> = new Set([
  "inventory.approve",
  "transaction.unvoid",
  "rbac",
]);

export type OwnerRole = typeof OWNER_ROLE;
export type EditableRole = (typeof EDITABLE_ROLES)[number];
export type Role = (typeof ALL_ROLES)[number];
export type ResourceAction = (typeof ACTIONS)[number];
export type PermissionScope = typeof PAGE_SCOPE | typeof RESOURCE_SCOPE;
export type PermissionAction = ResourceAction | typeof PAGE_ACTION;

export type PermissionEntry = {
  role: Role;
  scope: PermissionScope;
  target: string;
  action: PermissionAction;
  allowed: boolean;
};

export type EditablePermissionEntry = PermissionEntry & {
  role: EditableRole;
};

export type RolePermissions = Record<
  EditableRole,
  {
    pages: Record<string, boolean>;
    resources: Record<string, Record<ResourceAction, boolean>>;
  }
>;

export const PAGE_TARGETS = [
  "/dashboard",
  "/financial-report",
  "/pos",
  "/history",
  "/production",
  "/customers",
  "/products",
  "/suppliers",
  "/salespersons",
  "/shift",
  "/wa",
  "/settings",
  "/keuangan",
  "/help",
  "/changelog",
  "/inventory",
] as const;

export const RESOURCE_TARGETS = [
  "transaction",
  "transaction.unvoid",
  "financial-report",
  "chart-ai-insight",
  "financial-report.daily-report",
  "financial-report.daily-income",
  "financial-report.daily-outstanding-dp",
  "financial-report.daily-category",
  "financial-report.daily-subcategory",
  "financial-report.daily-payment-method",
  "financial-report.daily-comparison",
  "transaction.request",
  "transaction.auto_approve",
  "transaction.approve",
  "transaction.activity",
  "transaction.draft",
  "printing_receipt.processed",
  "surat_jalan",
  "surat_jalan.auto_approve",
  "production",
  "customer",
  "customer.receivable",
  "customer.receivable.payment",
  "customer.receivable.manual",
  "customer.receivable.manual.payment",
  "product",
  "product.price_log",
  "supplier",
  "supplier.shopping_request.edit",
  "supplier.shopping_request.correct_processed",
  "supplier.shopping_request.delete",
  "supplier.shopping_request.set_approved_qty",
  "supplier.shopping_request.approve_stock",
  "supplier.goods_purchase.approve",
  "supplier.goods_purchase.reject",
  "supplier.goods_purchase.correction",
  "supplier.backdated_purchase.correction",
  "supplier.backdated_payment.correction",
  "inventory",
  "inventory.approve",
  "inventory.internal_use",
  "inventory.out_log.verify",
  "inventory.inbound_receipt.approve",
  "inventory.inbound_receipt.reject",
  "inventory.inbound_receipt.edit",
  "inventory.inbound_receipt.create",
  "shift",
  "salesperson",
  "settings",
  "settings.price_rounding",
  "whatsapp",
  "rbac",
  "expense",
  "income",
  "proof_upload",
  "transaction.custom_price",
  "income.manual",
  "expense.manual_transfer",
  "expense.payable",
  "expense.payable.manual",
  "expense.payable.manual.payment",
  "expense.manual_transfer.edit",
  "expense.manual_transfer.allocation",
  "expense.giro",
  "financial-report.export",
  "product.import",
  "inventory.bulk",
] as const;

/** Missing transition rows inherit the effective legacy action, until first save. */
export const TRANSITION_RESOURCE_PERMISSIONS: Record<string, { legacyTarget: string; actions: readonly ResourceAction[] }> = {
  "transaction.custom_price": { legacyTarget: "product", actions: ["update"] },
  "income.manual": { legacyTarget: "income", actions: ["create", "read", "update", "delete"] },
  "expense.manual_transfer": { legacyTarget: "expense", actions: ["create", "update", "delete"] },
  "expense.payable": { legacyTarget: "expense", actions: ["create", "read", "update"] },
  "expense.giro": { legacyTarget: "expense", actions: ["read", "update"] },
  "financial-report.export": { legacyTarget: "financial-report", actions: ["read"] },
  "product.import": { legacyTarget: "product", actions: ["create", "read", "update"] },
  "inventory.bulk": { legacyTarget: "inventory", actions: ["read", "update"] },
};

type LegacyAction = "read" | "write" | "delete";

const LEGACY_PAGE_ACCESS: Record<string, Role[]> = {
  "/dashboard": ["OWNER", "ADMIN"],
  "/financial-report": ["OWNER", "ADMIN", "CASHIER", "SALES"],
  "/pos": ["OWNER", "ADMIN", "CASHIER", "SALES"],
  "/history": ["OWNER", "ADMIN", "CASHIER", "SALES"],
  "/production": ["OWNER", "ADMIN", "CASHIER", "SALES"],
  "/customers": ["OWNER", "ADMIN", "CASHIER", "SALES"],
  "/products": ["OWNER", "ADMIN"],
  "/suppliers": ["OWNER", "ADMIN", "INVENTORY"],
  "/salespersons": ["OWNER", "ADMIN"],
  "/shift": ["OWNER", "ADMIN", "CASHIER"],
  "/wa": ["OWNER", "ADMIN"],
  "/settings": ["OWNER", "ADMIN"],
  "/keuangan": ["OWNER", "ADMIN", "CASHIER"],
  "/help": ["OWNER", "ADMIN", "CASHIER", "SALES"],
  "/changelog": ["OWNER", "ADMIN", "CASHIER", "SALES", "INVENTORY"],
  "/inventory": ["OWNER", "ADMIN", "INVENTORY"],
};

const LEGACY_ACTION_ACCESS: Record<string, Record<LegacyAction, Role[]>> = {
  transaction: {
    read: ["OWNER", "ADMIN", "CASHIER", "SALES"],
    write: ["OWNER", "ADMIN", "CASHIER"],
    delete: [],
  },
  "financial-report": {
    read: ["OWNER", "ADMIN"],
    write: [],
    delete: [],
  },
  "transaction.request": {
    read: ["SALES"],
    write: ["SALES"],
    delete: ["SALES"],
  },
  "transaction.approve": {
    read: ["OWNER", "ADMIN", "CASHIER"],
    write: ["OWNER", "ADMIN", "CASHIER"],
    delete: ["OWNER", "ADMIN"],
  },
  production: {
    read: ["OWNER", "ADMIN", "CASHIER", "SALES"],
    write: ["OWNER", "ADMIN", "CASHIER"],
    delete: ["OWNER", "ADMIN"],
  },
  customer: {
    read: ["OWNER", "ADMIN", "CASHIER", "SALES"],
    write: ["OWNER", "ADMIN", "CASHIER", "SALES"],
    delete: ["OWNER", "ADMIN"],
  },
  product: {
    read: ["OWNER", "ADMIN", "CASHIER", "SALES"],
    write: ["OWNER", "ADMIN"],
    delete: ["OWNER", "ADMIN"],
  },
  "product.price_log": {
    read: ["OWNER", "ADMIN"],
    write: [],
    delete: [],
  },
  supplier: {
    read: ["OWNER", "ADMIN"],
    write: ["OWNER", "ADMIN"],
    delete: ["OWNER", "ADMIN"],
  },
  inventory: {
    read: ["OWNER", "ADMIN", "INVENTORY"],
    write: ["OWNER", "ADMIN", "INVENTORY"],
    delete: ["OWNER", "ADMIN"],
  },
  "inventory.approve": {
    read: ["OWNER"],
    write: ["OWNER"],
    delete: [],
  },
  shift: {
    read: ["OWNER", "ADMIN", "CASHIER", "SALES"],
    write: ["OWNER", "ADMIN", "CASHIER"],
    delete: ["OWNER", "ADMIN"],
  },
  salesperson: {
    read: ["OWNER", "ADMIN", "CASHIER", "SALES"],
    write: ["OWNER", "ADMIN"],
    delete: ["OWNER", "ADMIN"],
  },
  settings: {
    read: ["OWNER", "ADMIN"],
    write: ["OWNER", "ADMIN"],
    delete: ["OWNER", "ADMIN"],
  },
  whatsapp: {
    read: ["OWNER", "ADMIN"],
    write: ["OWNER", "ADMIN"],
    delete: ["OWNER", "ADMIN"],
  },
  rbac: {
    read: ["OWNER"],
    write: ["OWNER"],
    delete: ["OWNER"],
  },
  expense: {
    read: ["OWNER", "ADMIN", "CASHIER"],
    write: ["OWNER", "ADMIN", "CASHIER"],
    delete: ["OWNER", "ADMIN"],
  },
  income: {
    read: ["OWNER", "ADMIN", "CASHIER"],
    write: ["OWNER", "ADMIN", "CASHIER"],
    delete: ["OWNER", "ADMIN"],
  },
};

// Granular per-action overrides for resources where legacy write=create+update
// is too coarse. Entries here win over LEGACY_ACTION_ACCESS during defaults
// build-out. SALES can create a draft but cannot approve or cancel one.
const RESOURCE_GRANULAR_ACCESS: Partial<
  Record<string, Record<ResourceAction, Role[]>>
> = {
  "customer.receivable": {
    read: ["ADMIN", "CASHIER", "SALES"],
    create: ["ADMIN"],
    update: ["ADMIN"],
    delete: [],
  },
  "customer.receivable.payment": {
    read: [],
    create: ["ADMIN"],
    update: [],
    delete: [],
  },
  "financial-report.daily-report": { read: ["ADMIN", "CASHIER"], create: [], update: [], delete: [] },
  "chart-ai-insight": { read: ["ADMIN"], create: ["ADMIN"], update: [], delete: [] },
  "financial-report.daily-income": { read: ["ADMIN", "CASHIER", "SALES"], create: [], update: [], delete: [] },
  "financial-report.daily-outstanding-dp": { read: ["ADMIN", "SALES"], create: [], update: [], delete: [] },
  "financial-report.daily-category": { read: ["ADMIN", "SALES"], create: [], update: [], delete: [] },
  "financial-report.daily-subcategory": { read: ["ADMIN", "SALES"], create: [], update: [], delete: [] },
  "financial-report.daily-payment-method": { read: ["ADMIN", "CASHIER", "SALES"], create: [], update: [], delete: [] },
  "financial-report.daily-comparison": { read: ["CASHIER"], create: ["CASHIER"], update: ["CASHIER"], delete: [] },
  "transaction.auto_approve": {
    read: [],
    create: ["ADMIN", "CASHIER"],
    update: [],
    delete: [],
  },
  "supplier.shopping_request.edit": {
    read: [],
    create: [],
    update: [],
    delete: [],
  },
  "supplier.shopping_request.correct_processed": {
    read: [],
    create: [],
    update: [],
    delete: [],
  },
  "supplier.shopping_request.delete": {
    read: [],
    create: [],
    update: [],
    delete: [],
  },
  "supplier.shopping_request.set_approved_qty": {
    read: [],
    create: [],
    update: [],
    delete: [],
  },
  "supplier.shopping_request.approve_stock": {
    read: [],
    create: [],
    update: [],
    delete: [],
  },
  "supplier.goods_purchase.approve": {
    read: [],
    create: [],
    update: ["ADMIN"],
    delete: [],
  },
  "supplier.goods_purchase.reject": {
    read: [],
    create: [],
    update: ["ADMIN"],
    delete: [],
  },
  proof_upload: {
    read: [],
    create: [],
    update: [],
    delete: [],
  },
  "inventory.internal_use": {
    read: [],
    create: [],
    update: ["OWNER", "ADMIN", "INVENTORY"],
    delete: [],
  },
  "inventory.out_log.verify": {
    read: ["OWNER", "ADMIN", "INVENTORY"],
    create: [],
    update: ["OWNER", "ADMIN", "INVENTORY"],
    delete: [],
  },
  "inventory.inbound_receipt.create": {
    read: ["INVENTORY"],
    create: ["INVENTORY"],
    update: [],
    delete: [],
  },
  "transaction.draft": {
    read: ["OWNER", "ADMIN", "CASHIER", "SALES"],
    create: ["OWNER", "ADMIN", "CASHIER", "SALES"],
    update: ["OWNER", "ADMIN", "CASHIER"],
    delete: ["OWNER", "ADMIN", "CASHIER"],
  },
  surat_jalan: {
    read: ["OWNER", "ADMIN", "CASHIER", "SALES"],
    create: ["OWNER", "ADMIN", "CASHIER", "SALES"],
    update: ["OWNER"],
    delete: ["OWNER"],
  },
  "surat_jalan.auto_approve": {
    read: [],
    create: ["ADMIN", "CASHIER", "SALES"],
    update: [],
    delete: [],
  },
};

export function buildDefaultRolePermissions(): RolePermissions {
  const permissions = emptyRolePermissions();

  for (const role of EDITABLE_ROLES) {
    for (const page of PAGE_TARGETS) {
      permissions[role].pages[page] = LEGACY_PAGE_ACCESS[page]?.includes(role) ?? false;
    }

    for (const resource of RESOURCE_TARGETS) {
      const granular = RESOURCE_GRANULAR_ACCESS[resource];
      if (granular) {
        permissions[role].resources[resource] = {
          create: granular.create.includes(role),
          read: granular.read.includes(role),
          update: granular.update.includes(role),
          delete: granular.delete.includes(role),
        };
        continue;
      }
      permissions[role].resources[resource] = {
        create: LEGACY_ACTION_ACCESS[resource]?.write.includes(role) ?? false,
        read: LEGACY_ACTION_ACCESS[resource]?.read.includes(role) ?? false,
        update: LEGACY_ACTION_ACCESS[resource]?.write.includes(role) ?? false,
        delete: LEGACY_ACTION_ACCESS[resource]?.delete.includes(role) ?? false,
      };
    }
    for (const [target, transition] of Object.entries(TRANSITION_RESOURCE_PERMISSIONS)) {
      for (const action of ACTIONS) {
        permissions[role].resources[target][action] = transition.actions.includes(action)
          && permissions[role].resources[transition.legacyTarget][action];
      }
    }
  }

  return permissions;
}

/** A verification failure must not restore the installation's default grants. */
export function buildDeniedRolePermissions(): RolePermissions {
  return emptyRolePermissions();
}

export function normalizeRolePermissions(entries: PermissionEntry[] | null): RolePermissions {
  const permissions = buildDefaultRolePermissions();
  const explicitTransitions = new Set<string>();
  const configuredResources = new Set<string>();

  for (const entry of entries ?? []) {
    if (!isEditableRole(entry.role)) continue;

    const pageTarget = normalizePageTarget(entry.target);

    if (
      entry.scope === PAGE_SCOPE &&
      entry.action === PAGE_ACTION &&
      isKnownPageTarget(pageTarget)
    ) {
      permissions[entry.role].pages[pageTarget] = entry.allowed;
      continue;
    }

    if (
      entry.scope === RESOURCE_SCOPE &&
      isResourceAction(entry.action) &&
      isKnownResourceTarget(entry.target) &&
      !isOwnerLockedResource(entry.target)
    ) {
      configuredResources.add(`${entry.role}:${entry.target}:${entry.action}`);
      const transition = TRANSITION_RESOURCE_PERMISSIONS[entry.target];
      if (transition && !transition.actions.includes(entry.action)) continue;
      if (transition) explicitTransitions.add(`${entry.role}:${entry.target}:${entry.action}`);
      permissions[entry.role].resources[entry.target] ??= {
        create: false,
        read: false,
        update: false,
        delete: false,
      };
      permissions[entry.role].resources[entry.target][entry.action] = entry.allowed;
    }
  }

  for (const role of EDITABLE_ROLES) {
    for (const [target, transition] of Object.entries(TRANSITION_RESOURCE_PERMISSIONS)) {
      for (const action of transition.actions) {
        if (!explicitTransitions.has(`${role}:${target}:${action}`)) {
          permissions[role].resources[target][action] = permissions[role].resources[transition.legacyTarget][action];
        }
      }
    }
  }

  // Before the receivable migration runs, inherit old customer/transaction
  // grants only for missing rows. Explicit legacy denies and new overrides win.
  if (entries?.length) {
    for (const role of EDITABLE_ROLES) {
      if (!configuredResources.has(`${role}:inventory.internal_use:update`)) {
        permissions[role].resources["inventory.internal_use"].update = permissions[role].resources.inventory.update;
      }
      const customer = permissions[role].resources.customer;
      const transaction = permissions[role].resources.transaction;
      const receivable = permissions[role].resources["customer.receivable"];
      const payment = permissions[role].resources["customer.receivable.payment"];
      if (!configuredResources.has(`${role}:customer.receivable:read`)) {
        receivable.read = customer.read;
      }
      if (role === "ADMIN") {
        if (!configuredResources.has(`${role}:customer.receivable:create`)) receivable.create = customer.update;
        if (!configuredResources.has(`${role}:customer.receivable:update`)) receivable.update = customer.update;
        if (!configuredResources.has(`${role}:customer.receivable.payment:create`)) payment.create = customer.update && transaction.update;
      }
    }
  }

  return permissions;
}

export function flattenRolePermissions(permissions: RolePermissions): EditablePermissionEntry[] {
  return EDITABLE_ROLES.flatMap((role) => [
    ...Object.entries(permissions[role].pages).map(([target, allowed]) => ({
      role,
      scope: PAGE_SCOPE,
      target,
      action: PAGE_ACTION,
      allowed,
    })),
    ...Object.entries(permissions[role].resources).flatMap(([target, actions]) =>
      ACTIONS.map((action) => ({
        role,
        scope: RESOURCE_SCOPE,
        target,
        action,
        allowed: actions[action],
      })),
    ),
  ]);
}

export function canRoleAccessPage(
  role: Role,
  path: string,
  permissions: RolePermissions = buildDefaultRolePermissions(),
): boolean {
  if (role === OWNER_ROLE) return true;
  if (!isEditableRole(role)) return false;

  return permissions[role].pages[normalizePageTarget(path)] ?? false;
}

export function canRolePerformAction(
  role: Role,
  resource: string,
  action: ResourceAction,
  permissions: RolePermissions = buildDefaultRolePermissions(),
): boolean {
  if (role === OWNER_ROLE) return true;
  if (!isEditableRole(role)) return false;
  if (isOwnerLockedResource(resource)) return false;

  return permissions[role].resources[resource]?.[action] ?? false;
}

export function isEditableRole(value: string): value is EditableRole {
  return (EDITABLE_ROLES as readonly string[]).includes(value);
}

export function isValidRole(value: string): value is Role {
  return (ALL_ROLES as readonly string[]).includes(value);
}

export function isResourceAction(value: string): value is ResourceAction {
  return (ACTIONS as readonly string[]).includes(value);
}

export function isKnownPageTarget(target: string): boolean {
  return (PAGE_TARGETS as readonly string[]).includes(target);
}

export function isKnownResourceTarget(target: string): boolean {
  return (RESOURCE_TARGETS as readonly string[]).includes(target);
}

export function isOwnerLockedResource(target: string): boolean {
  return OWNER_LOCKED_RESOURCE_TARGETS.has(target);
}

export function normalizePageTarget(path: string): string {
  const segment = path.split("?")[0].split("#")[0].split("/").filter(Boolean)[0];
  return segment ? `/${segment}` : "/";
}

function emptyRolePermissions(): RolePermissions {
  return {
    ADMIN: { pages: {}, resources: {} },
    CASHIER: { pages: {}, resources: {} },
    SALES: { pages: {}, resources: {} },
    INVENTORY: { pages: {}, resources: {} },
  };
}
