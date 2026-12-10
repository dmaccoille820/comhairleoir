import type { ProjectPriority, ProjectStatus, WorkType } from "@/lib/validation/sraidainm";

const GITHUB_GRAPHQL_ENDPOINT = "https://api.github.com/graphql";

interface ProjectFieldOption {
  id: string;
  name: string;
}

interface ProjectFieldMeta {
  id: string;
  name: string;
  dataType: "TEXT" | "SINGLE_SELECT" | "NUMBER" | "DATE" | string;
  options?: ProjectFieldOption[];
}

interface ProjectBootstrapData {
  repositoryId: string;
  labels: Array<{ id: string; name: string }>;
  projectId: string;
  fields: ProjectFieldMeta[];
}

export interface GitHubProjectCustomFields {
  workType: WorkType;
  campaign: string;
  status: ProjectStatus;
  priority: ProjectPriority;
}

export interface GitHubSyncResult {
  issueId: string;
  issueNumber: number;
  issueUrl: string;
  projectItemId: string;
}

/**
 * Executes an authenticated GraphQL request against GitHub's GraphQL v4 API.
 */
async function githubGraphQL<TData>(
  query: string,
  variables: Record<string, unknown>
): Promise<TData> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    throw new Error("Missing GITHUB_TOKEN environment variable.");
  }

  const response = await fetch(GITHUB_GRAPHQL_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "comhairleoir-oibre-app",
    },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`GitHub GraphQL HTTP ${response.status}: ${text}`);
  }

  const payload = (await response.json()) as {
    data?: TData;
    errors?: Array<{ message: string }>;
  };

  if (payload.errors && payload.errors.length > 0) {
    throw new Error(
      `GitHub GraphQL error: ${payload.errors.map((e) => e.message).join("; ")}`
    );
  }

  if (!payload.data) {
    throw new Error("GitHub GraphQL returned empty data.");
  }

  return payload.data;
}

/**
 * Fetches repository ID, repository labels, and GitHub Project v2 metadata
 * (including custom field IDs and Single Select option IDs).
 */
async function getProjectBootstrapData(): Promise<ProjectBootstrapData> {
  const owner = process.env.GITHUB_OWNER;
  const repo = process.env.GITHUB_REPO;
  const ownerType = process.env.GITHUB_OWNER_TYPE === "organization" ? "organization" : "user";
  const projectNumber = Number(process.env.GITHUB_PROJECT_NUMBER);

  if (!owner || !repo || !Number.isInteger(projectNumber) || projectNumber <= 0) {
    throw new Error(
      "Missing or invalid GITHUB_OWNER, GITHUB_REPO, or GITHUB_PROJECT_NUMBER environment variables."
    );
  }

  const ownerField = ownerType === "organization" ? "organization" : "user";

  const query = `
    query GetProjectBootstrap($owner: String!, $repo: String!, $projectNumber: Int!) {
      repository(owner: $owner, name: $repo) {
        id
        labels(first: 50) {
          nodes {
            id
            name
          }
        }
      }
      ${ownerField}(login: $owner) {
        projectV2(number: $projectNumber) {
          id
          fields(first: 50) {
            nodes {
              ... on ProjectV2Field {
                id
                name
                dataType
              }
              ... on ProjectV2SingleSelectField {
                id
                name
                dataType
                options {
                  id
                  name
                }
              }
            }
          }
        }
      }
    }
  `;

  type RawBootstrapResponse = {
    repository: {
      id: string;
      labels: { nodes: Array<{ id: string; name: string }> };
    } | null;
    user?: {
      projectV2: {
        id: string;
        fields: { nodes: ProjectFieldMeta[] };
      } | null;
    };
    organization?: {
      projectV2: {
        id: string;
        fields: { nodes: ProjectFieldMeta[] };
      } | null;
    };
  };

  const data = await githubGraphQL<RawBootstrapResponse>(query, {
    owner,
    repo,
    projectNumber,
  });

  if (!data.repository) {
    throw new Error(`GitHub repository ${owner}/${repo} not found.`);
  }

  const projectV2 =
    ownerType === "organization"
      ? data.organization?.projectV2
      : data.user?.projectV2;

  if (!projectV2) {
    throw new Error(
      `GitHub Project v2 #${projectNumber} not found for ${ownerType} "${owner}".`
    );
  }

  return {
    repositoryId: data.repository.id,
    labels: data.repository.labels.nodes,
    projectId: projectV2.id,
    fields: projectV2.fields.nodes.filter((f) => Boolean(f && f.id && f.name)),
  };
}

/**
 * Updates a single custom field on a GitHub Project v2 item.
 * Supports both SINGLE_SELECT and TEXT field types gracefully.
 */
async function updateProjectFieldValue(params: {
  projectId: string;
  itemId: string;
  field: ProjectFieldMeta;
  desiredValue: string;
}) {
  const { projectId, itemId, field, desiredValue } = params;

  let valueInput: Record<string, string>;

  if (field.dataType === "SINGLE_SELECT") {
    const matchedOption = field.options?.find(
      (opt) => opt.name.trim().toLowerCase() === desiredValue.trim().toLowerCase()
    );
    if (!matchedOption) {
      console.warn(
        `[GitHubSync] Option "${desiredValue}" not found on field "${field.name}". Skipping.`
      );
      return;
    }
    valueInput = { singleSelectOptionId: matchedOption.id };
  } else if (field.dataType === "TEXT") {
    valueInput = { text: desiredValue };
  } else {
    console.warn(
      `[GitHubSync] Unsupported field dataType "${field.dataType}" for "${field.name}".`
    );
    return;
  }

  const mutation = `
    mutation UpdateProjectField(
      $projectId: ID!
      $itemId: ID!
      $fieldId: ID!
      $value: ProjectV2FieldValue!
    ) {
      updateProjectV2ItemFieldValue(
        input: {
          projectId: $projectId
          itemId: $itemId
          fieldId: $fieldId
          value: $value
        }
      ) {
        projectV2Item {
          id
        }
      }
    }
  `;

  await githubGraphQL(mutation, {
    projectId,
    itemId,
    fieldId: field.id,
    value: valueInput,
  });
}

/**
 * Defense-in-depth GDPR guard: redacts email addresses or phone-like strings
 * before anything is sent to an external GitHub Issue.
 */
export function redactPotentialPII(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/(\+44\s?7\d{3}|\b07\d{3})[\s-]?\d{3}[\s-]?\d{3}\b/g, "[REDACTED_PHONE]");
}

/**
 * Creates a GitHub Issue, attaches it to the configured GitHub Project v2 board,
 * and populates the custom fields: Cineál Oibre, Feachtas, Stádas, and Tosaíocht.
 */
export async function createGitHubIssueAndAddToProject(input: {
  title: string;
  body: string;
  labelNames?: string[];
  customFields: GitHubProjectCustomFields;
}): Promise<GitHubSyncResult> {
  const bootstrap = await getProjectBootstrapData();

  // Match any requested labels that already exist on the repository
  const requestedSet = new Set(
    (input.labelNames ?? []).map((name) => name.trim().toLowerCase())
  );
  const labelIds = bootstrap.labels
    .filter((label) => requestedSet.has(label.name.trim().toLowerCase()))
    .map((label) => label.id);

  // 1. Create the GitHub Issue (with GDPR redaction safety pass)
  const createIssueMutation = `
    mutation CreateIssue(
      $repositoryId: ID!
      $title: String!
      $body: String!
      $labelIds: [ID!]
    ) {
      createIssue(
        input: {
          repositoryId: $repositoryId
          title: $title
          body: $body
          labelIds: $labelIds
        }
      ) {
        issue {
          id
          number
          url
        }
      }
    }
  `;

  const issueData = await githubGraphQL<{
    createIssue: { issue: { id: string; number: number; url: string } };
  }>(createIssueMutation, {
    repositoryId: bootstrap.repositoryId,
    title: redactPotentialPII(input.title),
    body: redactPotentialPII(input.body),
    labelIds: labelIds.length > 0 ? labelIds : undefined,
  });

  const issue = issueData.createIssue.issue;

  // 2. Add the Issue to the GitHub Project v2 board
  const addToProjectMutation = `
    mutation AddIssueToProject($projectId: ID!, $contentId: ID!) {
      addProjectV2ItemById(input: { projectId: $projectId, contentId: $contentId }) {
        item {
          id
        }
      }
    }
  `;

  const projectItemData = await githubGraphQL<{
    addProjectV2ItemById: { item: { id: string } };
  }>(addToProjectMutation, {
    projectId: bootstrap.projectId,
    contentId: issue.id,
  });

  const projectItemId = projectItemData.addProjectV2ItemById.item.id;

  // 3. Populate Custom Fields: Cineál Oibre, Feachtas, Stádas, Tosaíocht
  const fieldMappings: Array<{ fieldName: string; value: string }> = [
    { fieldName: "Cineál Oibre", value: input.customFields.workType },
    { fieldName: "Feachtas", value: input.customFields.campaign },
    { fieldName: "Stádas", value: input.customFields.status },
    { fieldName: "Tosaíocht", value: input.customFields.priority },
  ];

  for (const mapping of fieldMappings) {
    const field = bootstrap.fields.find(
      (f) => f.name.trim().toLowerCase() === mapping.fieldName.toLowerCase()
    );
    if (!field) {
      console.warn(
        `[GitHubSync] Custom field "${mapping.fieldName}" not found in Project #${process.env.GITHUB_PROJECT_NUMBER}.`
      );
      continue;
    }

    await updateProjectFieldValue({
      projectId: bootstrap.projectId,
      itemId: projectItemId,
      field,
      desiredValue: mapping.value,
    });
  }

  return {
    issueId: issue.id,
    issueNumber: issue.number,
    issueUrl: issue.url,
    projectItemId,
  };
}
