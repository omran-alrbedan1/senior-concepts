import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

export interface ExplainNode {
  'Node Type': string;
  'Relation Name'?: string;
  'Index Name'?: string;
  'Scan Direction'?: string;
  'Plan Rows': number;
  'Actual Rows'?: number;
  'Actual Loops'?: number;
  'Actual Startup Time'?: number;
  'Actual Total Time'?: number;
  'Rows Removed by Filter'?: number;
  'Heap Fetches'?: number;
  'Sort Method'?: string;
  'Shared Hit Blocks'?: number;
  'Shared Read Blocks'?: number;
  Plans?: ExplainNode[];
}

export interface ExplainSummary {
  executionTimeMs: number;
  planningTimeMs: number;
  totalSharedHitBlocks: number;
  totalSharedReadBlocks: number;
  nodes: ExplainNode[];
  scanTypes: string[];
  indexNames: string[];
  rowsRemovedByFilter: number;
}

export interface ScenarioDefinition {
  sql: string;
  description: string;
  parameters: string[];
}

const SCENARIOS: Record<string, ScenarioDefinition> = {
  user_orders: {
    description: 'Scenario 1: latest orders for a user (idx_orders_user_created)',
    sql: 'SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10',
    parameters: ['userId'],
  },
  completed_user_orders: {
    description: 'Scenario 2: completed orders for a user (idx_orders_user_status_created)',
    sql: "SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 10",
    parameters: ['userId'],
  },
  date_range: {
    description: 'Scenario 3: orders in a date range (idx_orders_created_at)',
    sql: 'SELECT * FROM orders WHERE created_at BETWEEN $1 AND $2',
    parameters: ['from', 'to'],
  },
  filter_and_sort: {
    description: 'Scenario 4: completed user orders sorted by date, limit 20',
    sql: "SELECT * FROM orders WHERE user_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 20",
    parameters: ['userId'],
  },
  recent_completed: {
    description: 'Partial index created concurrently (idx_orders_completed_created_at)',
    sql: "SELECT id, user_id, total, created_at FROM orders WHERE status = 'completed' ORDER BY created_at DESC LIMIT 20",
    parameters: [],
  },
  reference_lookup: {
    description: 'Unique index lookup (idx_orders_reference_code)',
    sql: 'SELECT * FROM orders WHERE reference_code = $1',
    parameters: ['referenceCode'],
  },
  expression_without_index: {
    description: 'Expression predicate that cannot use a plain B-Tree on reference_code',
    sql: 'SELECT * FROM orders WHERE lower(reference_code) = $1',
    parameters: ['referenceCode'],
  },
  analytics_by_status: {
    description: 'Aggregation grouped by status (selective column projection)',
    sql: 'SELECT status, COUNT(*) AS count, SUM(total) AS revenue FROM orders GROUP BY status',
    parameters: [],
  },
};

@Injectable()
export class ExplainService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  listScenarios(): Array<{ name: string } & ScenarioDefinition> {
    return Object.entries(SCENARIOS).map(([name, definition]) => ({
      name,
      ...definition,
    }));
  }

  async runScenario(
    name: string,
    requestParams: {
      userId?: string;
      from?: string;
      to?: string;
      referenceCode?: string;
    },
  ): Promise<{
    scenario: string;
    description: string;
    sql: string;
    parameters: unknown[];
    rawPlan: unknown;
    summary: ExplainSummary;
  }> {
    const scenario = SCENARIOS[name];
    if (!scenario) {
      throw new BadRequestException(
        `Unknown scenario "${name}". Available: ${Object.keys(SCENARIOS).join(', ')}`,
      );
    }

    const values = scenario.parameters.map((key) => {
      const value = requestParams[key as keyof typeof requestParams];
      if (!value) {
        throw new BadRequestException(`Query parameter "${key}" is required`);
      }
      return value;
    });

    const rows = await this.dataSource.query<
      Array<{
        'QUERY PLAN': Array<{
          Plan: ExplainNode;
          'Execution Time': number;
          'Planning Time': number;
        }>;
      }>
    >(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${scenario.sql}`, values);
    const rawPlan = rows[0]['QUERY PLAN'][0];
    const root = rawPlan.Plan;

    const nodes = this.flatten(root);
    const scanTypes = nodes.map((node) => node['Node Type']);
    const indexNames = nodes
      .map((node) => node['Index Name'])
      .filter((name): name is string => Boolean(name));

    return {
      scenario: name,
      description: scenario.description,
      sql: scenario.sql,
      parameters: values,
      rawPlan,
      summary: {
        executionTimeMs: Number(rawPlan['Execution Time']),
        planningTimeMs: Number(rawPlan['Planning Time']),
        totalSharedHitBlocks: nodes.reduce(
          (sum, node) => sum + (node['Shared Hit Blocks'] ?? 0),
          0,
        ),
        totalSharedReadBlocks: nodes.reduce(
          (sum, node) => sum + (node['Shared Read Blocks'] ?? 0),
          0,
        ),
        nodes,
        scanTypes,
        indexNames,
        rowsRemovedByFilter: nodes.reduce(
          (sum, node) => sum + (node['Rows Removed by Filter'] ?? 0),
          0,
        ),
      },
    };
  }

  private flatten(node: ExplainNode): ExplainNode[] {
    return [node, ...(node.Plans ?? []).flatMap((child) => this.flatten(child))];
  }
}
