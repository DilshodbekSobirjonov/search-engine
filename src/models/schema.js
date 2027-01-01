// Logical model shared by the local backend and the standalone ER viewer.
// This describes records; it is not a MongoDB connection or a persistence layer.
const semanticSearchModel = {
  entities: [
    {
      name: "sources",
      label: "Sources",
      color: "blue",
      description: "A single uploaded document or text source.",
      fields: [
        {
          name: "_id",
          local: "string",
          mongo: "ObjectId",
          key: "PK",
          required: true,
          description: "Unique source identifier.",
        },
        {
          name: "title",
          local: "string",
          mongo: "string",
          required: true,
          description: "Title of the book, document, or other source.",
        },
        {
          name: "format",
          local: "string",
          mongo: "string",
          required: true,
          description: "Input data format, such as PDF or TXT.",
        },
      ],
      example: { _id: "source-1", title: "Example book", format: "pdf" },
    },
    {
      name: "entries",
      label: "Entries",
      color: "green",
      description:
        "Canonical source text from which the matching fragment context is extracted.",
      fields: [
        {
          name: "_id",
          local: "string",
          mongo: "ObjectId",
          key: "PK",
          required: true,
          description: "Unique text entry identifier.",
        },
        {
          name: "source_id",
          local: "string",
          mongo: "ObjectId",
          key: "FK",
          required: true,
          references: "sources._id",
          description: "Source to which the entry belongs.",
        },
        {
          name: "position",
          local: "integer",
          mongo: "int",
          required: true,
          description: "Zero-based position of the entry within the source.",
        },
        {
          name: "heading",
          local: "string",
          mongo: "string",
          required: false,
          description: "Optional section heading.",
        },
        {
          name: "body",
          local: "string",
          mongo: "string",
          required: true,
          description: "Full entry text used to determine chunk boundaries.",
        },
        {
          name: "locator",
          local: "string",
          mongo: "string",
          required: true,
          description:
            "Location within the original document, such as a page. The location format is still under discussion.",
        },
        {
          name: "allow_direct",
          local: "boolean",
          mongo: "bool",
          required: true,
          description:
            "Flag indicating whether the entry can provide a direct answer. Usage rules are not yet finalized.",
        },
      ],
      example: {
        _id: "entry-1",
        source_id: "source-1",
        position: 0,
        heading: "Introduction",
        body: "Semantic search uses the meaning of text.",
        locator: "Page 1",
        allow_direct: false,
      },
      constraints: ["Unique pair (source_id, position)"],
    },
    {
      name: "chunks",
      label: "Chunks",
      color: "violet",
      description:
        "Searchable entry fragment with source text offsets and a semantic embedding vector.",
      fields: [
        {
          name: "_id",
          local: "string",
          mongo: "ObjectId",
          key: "PK",
          required: true,
          description: "Unique chunk identifier.",
        },
        {
          name: "entry_id",
          local: "string",
          mongo: "ObjectId",
          key: "FK",
          required: true,
          references: "entries._id",
          description: "Reference to the entry containing the source text.",
        },
        {
          name: "start",
          local: "integer",
          mongo: "int",
          required: true,
          description:
            "Start of the chunk relative to body. The offset unit must be agreed upon.",
        },
        {
          name: "end",
          local: "integer",
          mongo: "int",
          required: true,
          description:
            "End of the chunk relative to body. Must be greater than start.",
        },
        {
          name: "embedding",
          local: "number[]",
          mongo: "double[]",
          required: true,
          description:
            "Numeric vector computed by the embedding model. Dimensions depend on the selected model.",
        },
      ],
      example: {
        _id: "chunk-1",
        entry_id: "entry-1",
        start: 0,
        end: 21,
        embedding: [0.12, -0.08, 0.31],
      },
      constraints: [
        "start ≥ 0",
        "end > start",
        "Unique tuple (entry_id, start, end)",
      ],
    },
  ],
  relationships: [
    { from: "sources", to: "entries", field: "source_id", cardinality: "1:N" },
    { from: "entries", to: "chunks", field: "entry_id", cardinality: "1:N" },
  ],
};

// CommonJS for the backend; browser global for opening index.html directly.
if (typeof module !== "undefined" && module.exports)
  module.exports = semanticSearchModel;
if (typeof window !== "undefined")
  window.semanticSearchModel = semanticSearchModel;
