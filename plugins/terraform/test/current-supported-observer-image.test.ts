import { expect, test } from 'bun:test';
import { GCP_TERRAFORM_OBSERVER_IMAGE } from '../../gcloud/src/ce/observer-scope';
import { GCP_OBSERVER_IMAGE_PIN } from '../src/gcp-observer-image-pin';

test('current campaign pins match the supported Ubuntu family image and its original numeric identity', () => {
  expect(GCP_TERRAFORM_OBSERVER_IMAGE).toEqual({
    project: 'ubuntu-os-cloud',
    name: 'ubuntu-2404-noble-amd64-v20261130',
    id: '5875593733027677216',
  });
  expect(GCP_OBSERVER_IMAGE_PIN).toMatchObject({
    ...GCP_TERRAFORM_OBSERVER_IMAGE,
    selfLink:
      'https://www.googleapis.com/compute/v1/projects/ubuntu-os-cloud/global/images/ubuntu-2404-noble-amd64-v20261130',
    architecture: 'X86_64',
    status: 'READY',
  });
});
