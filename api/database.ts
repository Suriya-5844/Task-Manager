import { createConnection, createPool, type Pool } from 'mysql2/promise';

let pool: Pool | undefined;
let initialization: Promise<Pool> | undefined;

const schema = [
  `CREATE TABLE IF NOT EXISTS profiles (
    id CHAR(36) NOT NULL PRIMARY KEY,
    display_name VARCHAR(80) NOT NULL DEFAULT '',
    theme ENUM('light', 'dark') NOT NULL DEFAULT 'light',
    notifications JSON NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS categories (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    name VARCHAR(40) NOT NULL,
    color CHAR(7) NOT NULL DEFAULT '#7667f8',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY categories_user_name_unique (user_id, name),
    UNIQUE KEY categories_id_user_unique (id, user_id),
    CONSTRAINT categories_profile_fk FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    category_id CHAR(36) NULL,
    title VARCHAR(160) NOT NULL,
    description TEXT NOT NULL,
    status ENUM('todo', 'in_progress', 'completed') NOT NULL DEFAULT 'todo',
    priority ENUM('low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'medium',
    due_date DATE NULL,
    tags JSON NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY tasks_user_created_idx (user_id, created_at),
    KEY tasks_user_due_idx (user_id, due_date),
    KEY tasks_user_status_idx (user_id, status),
    CONSTRAINT tasks_profile_fk FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
    CONSTRAINT tasks_category_fk FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS subtasks (
    id CHAR(36) NOT NULL PRIMARY KEY,
    task_id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    title VARCHAR(160) NOT NULL,
    completed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY subtasks_task_idx (task_id),
    CONSTRAINT subtasks_task_fk FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
    CONSTRAINT subtasks_profile_fk FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS activity_logs (
    id CHAR(36) NOT NULL PRIMARY KEY,
    user_id CHAR(36) NOT NULL,
    task_id CHAR(36) NULL,
    action ENUM('created', 'updated', 'completed', 'deleted') NOT NULL,
    details VARCHAR(160) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY activity_user_created_idx (user_id, created_at),
    CONSTRAINT activity_profile_fk FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
    CONSTRAINT activity_task_fk FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
  ) ENGINE=InnoDB`,
];

function databaseConfig() {
  const database = process.env.MYSQL_DATABASE || 'taskflow';
  const user = process.env.MYSQL_USER?.trim();
  const password = process.env.MYSQL_PASSWORD;
  if (!user || password === undefined) {
    throw new Error('Set MYSQL_USER and MYSQL_PASSWORD before connecting to MySQL. MYSQL_PASSWORD may be empty for a passwordless local account.');
  }
  if (!/^[A-Za-z0-9_]+$/.test(database)) {
    throw new Error('MYSQL_DATABASE may contain only letters, numbers, and underscores.');
  }
  const port = Number(process.env.MYSQL_PORT || 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('MYSQL_PORT must be a valid TCP port.');
  }
  return {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port,
    user,
    password,
    database,
    ssl: process.env.MYSQL_SSL === 'true' ? {} : undefined,
  };
}

async function initialize(): Promise<Pool> {
  const config = databaseConfig();
  const connection = await createConnection({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    connectTimeout: 5000,
  });
  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } finally {
    await connection.end();
  }

  const databasePool = createPool({
    ...config,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    timezone: 'Z',
    dateStrings: ['DATE'],
  });
  try {
    for (const statement of schema) await databasePool.query(statement);
  } catch (error) {
    await databasePool.end();
    throw error;
  }
  pool = databasePool;
  return databasePool;
}

export function getDatabasePool(): Promise<Pool> {
  if (!initialization) {
    initialization = initialize().catch((error: unknown) => {
      initialization = undefined;
      throw error;
    });
  }
  return initialization;
}

export async function closeDatabasePool(): Promise<void> {
  if (pool) await pool.end();
  pool = undefined;
  initialization = undefined;
}
