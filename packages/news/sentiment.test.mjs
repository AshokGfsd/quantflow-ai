import {test} from 'node:test';import assert from 'node:assert/strict';import {contentHash,validateSentimentReport} from './sentiment.mjs';
const article={id:'a'.repeat(64),contentHash:contentHash('Heading','Summary'),label:'positive',scores:{negative:.1,neutral:.2,positive:.7},executionAllowed:false};
const report={model:'ProsusAI/finbert',scope:'ENGLISH_TEXT_SENTIMENT_RESEARCH',executionAllowed:false,articles:[article]};
test('valid report binds to exact text',()=>{assert.equal(validateSentimentReport(report)[0].contentHash,article.contentHash);assert.notEqual(contentHash('Heading','Updated'),article.contentHash);});
test('rejects invalid score, wrong label, duplicate and execution flag',()=>{for(const a of [{...article,label:'negative'},{...article,scores:{negative:.1,neutral:.2,positive:.8}},{...article,executionAllowed:true}])assert.throws(()=>validateSentimentReport({...report,articles:[a]}));assert.throws(()=>validateSentimentReport({...report,articles:[article,article]}));});
