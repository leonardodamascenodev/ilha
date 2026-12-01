// SPDX-License-Identifier: GPL-2.0-or-later
//
// Textos em pt-BR para o que o Claude Code está fazendo. O hook só grava
// {tool, arg} (ferramenta + alvo curto); as frases moram aqui.

/** "mcp__github__create_issue" → "github: create issue". */
export function toolLabel(tool) {
    if (tool?.startsWith('mcp__')) {
        const [, server = '', action = ''] = tool.split('__');
        return action ? `${server}: ${action.replaceAll('_', ' ')}` : server;
    }
    return tool ?? '';
}

/** "editando app.js", "rodando npm test", "pensando…" */
export function describeActivity(activity) {
    if (!activity)
        return 'pensando…';
    const {tool, arg} = activity;
    const or = (withArg, without) => (arg ? withArg : without);
    switch (tool) {
    case 'Bash':
        return or(`rodando ${arg}`, 'rodando um comando');
    case 'Read':
        return or(`lendo ${arg}`, 'lendo um arquivo');
    case 'Edit': case 'MultiEdit': case 'NotebookEdit':
        return or(`editando ${arg}`, 'editando um arquivo');
    case 'Write':
        return or(`escrevendo ${arg}`, 'escrevendo um arquivo');
    case 'Grep':
        return or(`procurando “${arg}”`, 'procurando no código');
    case 'Glob':
        return or(`buscando arquivos ${arg}`, 'buscando arquivos');
    case 'WebSearch':
        return or(`pesquisando na web: ${arg}`, 'pesquisando na web');
    case 'WebFetch':
        return or(`abrindo ${arg}`, 'abrindo uma página');
    case 'Task': case 'Agent':
        return or(`subagente: ${arg}`, 'rodando um subagente');
    case 'TodoWrite': case 'TaskCreate': case 'TaskUpdate':
        return 'atualizando as tarefas';
    case 'Skill':
        return or(`usando a skill ${arg}`, 'usando uma skill');
    case 'AskUserQuestion':
        return 'fazendo uma pergunta';
    case 'ExitPlanMode':
        return 'apresentando o plano';
    }
    if (tool.startsWith('mcp__'))
        return toolLabel(tool);
    return or(`${tool}: ${arg}`, `usando ${tool}`);
}

/** O que a ferramenta quer fazer, para o cartão de permissão. */
export function permissionVerb(tool) {
    switch (tool) {
    case 'Bash':
        return 'quer rodar';
    case 'Read':
        return 'quer ler';
    case 'Edit': case 'MultiEdit': case 'NotebookEdit':
        return 'quer editar';
    case 'Write':
        return 'quer escrever';
    case 'WebFetch':
        return 'quer abrir';
    case 'WebSearch':
        return 'quer pesquisar';
    case 'Grep': case 'Glob':
        return 'quer buscar';
    }
    return `quer usar ${toolLabel(tool)}`;
}

/** 42 s → "42s"; 125 s → "2m 05s"; 3700 s → "1h 01m". */
export function formatElapsed(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const pad = n => String(n).padStart(2, '0');
    if (s < 60)
        return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60)
        return `${m}m ${pad(s % 60)}s`;
    return `${Math.floor(m / 60)}h ${pad(m % 60)}m`;
}
