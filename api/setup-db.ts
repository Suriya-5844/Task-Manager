import 'dotenv/config';
import { closeDatabasePool, getDatabasePool } from './database.js';

try {
  await getDatabasePool();
  console.log('TaskFlow MySQL database and tables are ready.');
} catch (error) {
  console.error('Unable to initialize the TaskFlow MySQL database:', error);
  process.exitCode = 1;
} finally {
  await closeDatabasePool();
}
