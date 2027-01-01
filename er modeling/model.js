// mongosh: run in a new database. The application manages references and child-record deletion.
db.createCollection("sources", {
  "validator": {
    "$jsonSchema": {
      "bsonType": "object",
      "required": [
        "_id",
        "title",
        "format"
      ],
      "properties": {
        "_id": {
          "bsonType": "objectId"
        },
        "title": {
          "bsonType": "string",
          "minLength": 1
        },
        "format": {
          "bsonType": "string",
          "minLength": 1
        }
      }
    }
  }
});
db.createCollection("entries", {
  "validator": {
    "$jsonSchema": {
      "bsonType": "object",
      "required": [
        "_id",
        "source_id",
        "position",
        "body",
        "locator",
        "allow_direct"
      ],
      "properties": {
        "_id": {
          "bsonType": "objectId"
        },
        "source_id": {
          "bsonType": "objectId"
        },
        "position": {
          "bsonType": "int",
          "minimum": 0
        },
        "heading": {
          "bsonType": "string",
          "minLength": 1
        },
        "body": {
          "bsonType": "string",
          "minLength": 1
        },
        "locator": {
          "bsonType": "string",
          "minLength": 1
        },
        "allow_direct": {
          "bsonType": "bool"
        }
      }
    }
  }
});
db.createCollection("chunks", {
  "validator": {
    "$jsonSchema": {
      "bsonType": "object",
      "required": [
        "_id",
        "entry_id",
        "start",
        "end",
        "embedding"
      ],
      "properties": {
        "_id": {
          "bsonType": "objectId"
        },
        "entry_id": {
          "bsonType": "objectId"
        },
        "start": {
          "bsonType": "int",
          "minimum": 0
        },
        "end": {
          "bsonType": "int",
          "minimum": 1
        },
        "embedding": {
          "bsonType": "array",
          "minItems": 1,
          "items": {
            "bsonType": [
              "double",
              "int"
            ]
          }
        }
      }
    },
    "$expr": {
      "$lt": [
        "$start",
        "$end"
      ]
    }
  }
});
db.entries.createIndex({source_id:1,position:1},{unique:true});
db.chunks.createIndex({entry_id:1,start:1,end:1},{unique:true});
// Create the vector index on embedding separately after selecting the model and dimensions.
