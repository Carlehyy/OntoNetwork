/**
 * 输出投影：把数据库行裁剪成与原版 *Out schema 完全一致的对外结构。
 * 重要：借此剔除敏感/内部字段（password_hash、api_key_encrypted、file_path、converted_md）。
 */
type Row = Record<string, unknown>;

export function userOut(u: Row): Row {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    role: u.role,
    is_active: u.is_active,
    created_at: u.created_at,
  };
}

export function ontologyOut(o: Row): Row {
  return {
    id: o.id,
    name: o.name,
    domain: o.domain,
    description: o.description ?? null,
    version: o.version,
    status: o.status,
    created_by: o.created_by,
    created_at: o.created_at,
    updated_at: o.updated_at,
  };
}

export function ontologyListItem(o: Row): Row {
  return {
    id: o.id,
    name: o.name,
    domain: o.domain,
    version: o.version,
    status: o.status,
    created_by: o.created_by,
    created_at: o.created_at,
    updated_at: o.updated_at,
  };
}

export function entityOut(e: Row): Row {
  return {
    id: e.id,
    ontology_id: e.ontology_id,
    name_cn: e.name_cn,
    name_en: e.name_en ?? null,
    type: e.type ?? null,
    description: e.description ?? null,
    properties: e.properties ?? {},
    confidence: e.confidence ?? 1.0,
    version: e.version ?? 'v0.1',
    created_at: e.created_at,
    updated_at: e.updated_at,
  };
}

export function logicOut(r: Row): Row {
  return {
    id: r.id,
    ontology_id: r.ontology_id,
    name_cn: r.name_cn,
    name_en: r.name_en ?? null,
    description: r.description ?? null,
    formula: r.formula ?? null,
    confidence: r.confidence ?? 1.0,
    version: r.version ?? 'v0.1',
    linked_entities: r.linked_entities ?? [],
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function actionOut(a: Row): Row {
  return {
    id: a.id,
    ontology_id: a.ontology_id,
    name_cn: a.name_cn,
    name_en: a.name_en ?? null,
    description: a.description ?? null,
    execution_rule: a.execution_rule ?? null,
    function_code: a.function_code ?? null,
    linked_entities: a.linked_entities ?? [],
    linked_logic_ids: a.linked_logic_ids ?? [],
    confidence: a.confidence ?? 1.0,
    version: a.version ?? 'v0.1',
    created_at: a.created_at,
    updated_at: a.updated_at,
  };
}

export function modelConfigOut(c: Row): Row {
  return {
    id: c.id,
    name: c.name,
    provider: c.provider,
    api_base: c.api_base ?? null,
    models: c.models ?? [],
    created_by: c.created_by,
    created_at: c.created_at,
    updated_at: c.updated_at,
  };
}

export function fileOut(f: Row): Row {
  return {
    id: f.id,
    ontology_id: f.ontology_id,
    filename: f.filename,
    file_size: f.file_size,
    mime_type: f.mime_type ?? null,
    created_at: f.created_at,
  };
}

export function promptOut(p: Row): Row {
  return {
    id: p.id,
    name: p.name,
    domain: p.domain,
    content: p.content,
    version: p.version,
    created_by: p.created_by,
    created_at: p.created_at,
    updated_at: p.updated_at,
  };
}

export function taskOut(t: Row): Row {
  return {
    id: t.id,
    ontology_id: t.ontology_id,
    prompt_id: t.prompt_id ?? null,
    model_id: t.model_id ?? null,
    status: t.status,
    parameters: t.parameters ?? {},
    progress: t.progress ?? {},
    error: t.error ?? null,
    validation_report: t.validation_report ?? null,
    created_at: t.created_at,
    updated_at: t.updated_at,
  };
}
