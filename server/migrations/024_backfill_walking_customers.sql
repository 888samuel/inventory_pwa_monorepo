INSERT INTO customers (organization_id, name, is_walking)
SELECT organizations.id, 'Walking customer', true
FROM organizations
WHERE NOT EXISTS (
  SELECT 1
  FROM customers
  WHERE customers.organization_id = organizations.id
    AND customers.is_walking
);
